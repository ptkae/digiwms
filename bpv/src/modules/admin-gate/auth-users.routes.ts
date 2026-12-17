import { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db, isPostgresConnected, memoryStore } from '../../config/db';
import { publishRealtimeEvent } from '../../config/mqtt';
import { generateToken, authenticate, requireRoles, JwtUserPayload, UserPermissions } from '../../middleware/auth';

const JWT_SECRET = process.env.JWT_SECRET || 'digiwms-rahasia-super-aman-2026';

let permissionsColumnReady = false;
async function ensureUserPermissionsColumn() {
  if (!isPostgresConnected || permissionsColumnReady) return;
  try {
    await db.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS custom_permissions jsonb');
    permissionsColumnReady = true;
  } catch (err) {
    console.warn('[Users] Gagal memastikan kolom custom_permissions:', (err as any)?.message);
  }
}

const VALID_PERM_KEYS: Array<keyof UserPermissions> = [
  'gudang',
  'pos',
  'gate',
  'aset',
  'laporan',
  'adminUser',
];

function normalizePermLevel(val: unknown): 'full' | 'view' | 'none' | null {
  if (val === undefined || val === null) return null;
  if (val === true) return 'full';
  if (val === false) return 'none';
  const str = String(val).trim().toLowerCase();
  if (str === 'full' || str === 'view' || str === 'none') return str;
  return null;
}

function sanitizeCustomPermissions(input: unknown): UserPermissions | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  const src = input as Record<string, unknown>;
  const cleaned: UserPermissions = {};
  let hasValidKey = false;
  for (const key of VALID_PERM_KEYS) {
    const level = normalizePermLevel(src[key]);
    if (level !== null) {
      cleaned[key] = level;
      hasValidKey = true;
    }
  }
  if ('laporanAset' in src && src.laporanAset !== undefined && src.laporanAset !== null) {
    const legacyLevel = normalizePermLevel(src.laporanAset);
    if (legacyLevel !== null) {
      if (cleaned.aset === undefined) cleaned.aset = legacyLevel;
      if (cleaned.laporan === undefined) cleaned.laporan = legacyLevel;
      hasValidKey = true;
    }
  }
  return hasValidKey ? cleaned : null;
}

export async function registerAuthUsersRoutes(app: FastifyInstance) {

  // 3. POST Login Resmi (Validasi Username & Password Hash + Catat ke Audit Log)
  app.post('/api/auth/login', async (request, reply) => {
    const { username, password } = request.body as { username: string; password?: string };

    if (!username || !password) {
      return reply
        .code(400)
        .send({ success: false, message: 'Username dan password wajib diisi!' });
    }

    if (isPostgresConnected) {
      await ensureUserPermissionsColumn();
      const res = await db.query(
        'SELECT id, username, password_hash, full_name, role, is_active, custom_permissions FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)',
        [username.trim()]
      );
      if (res.rows.length === 0) {
        return reply
          .code(401)
          .send({ success: false, message: 'Username atau password salah!' });
      }
      const user = res.rows[0];
      if (!user.is_active) {
        return reply
          .code(403)
          .send({ success: false, message: 'Akun personel ini sedang dinonaktifkan oleh Admin!' });
      }

      // Verifikasi kata sandi ter-hash dengan bcrypt
      const isMatch = await bcrypt.compare(password, user.password_hash || '');
      if (!isMatch) {
        return reply
          .code(401)
          .send({ success: false, message: 'Username atau password salah!' });
      }

      await db.query('INSERT INTO audit_logs (user_id, action, payload) VALUES ($1, $2, $3)', [
        user.id,
        'USER_LOGIN',
        JSON.stringify({
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          note: `Login berhasil ke sistem DIGI WMS (${user.role}) - Verified with bcrypt`,
        }),
      ]);

      const { password_hash: _ph, ...safeUser } = user;
      const token = generateToken(safeUser);
      return {
        status: 'ok',
        success: true,
        message: `Selamat datang, ${user.full_name} (${user.role})`,
        token,
        user: safeUser,
        data: { user: safeUser, token },
      };
    }

    const user = memoryStore.users.find(
      (u) => u.username.toLowerCase() === String(username || '').trim().toLowerCase()
    );
    if (!user) {
      return reply
        .code(401)
        .send({ success: false, message: 'Username atau password salah!' });
    }
    if (!user.is_active) {
      return reply
        .code(403)
        .send({ success: false, message: 'Akun personel ini sedang dinonaktifkan oleh Admin!' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash || '');
    if (!isMatch) {
      return reply
        .code(401)
        .send({ success: false, message: 'Username atau password salah!' });
    }

    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: user.id,
      user_name: user.full_name,
      action: 'USER_LOGIN',
      payload: {
        username: user.username,
        role: user.role,
        note: `Login berhasil ke portal DIGI WMS (${user.role}) - Verified with bcrypt`,
      },
      created_at: new Date().toISOString(),
    });

    publishRealtimeEvent('digiwms/audit/login', {
      username: user.username,
      full_name: user.full_name,
      role: user.role,
    });

    const { password_hash: _ph, ...safeUser } = user;
    const token = generateToken(safeUser);
    return {
      status: 'ok',
      success: true,
      message: `Selamat datang, ${user.full_name} (${user.role})`,
      token,
      user: safeUser,
      data: { user: safeUser, token },
    };
  });

  // 3B. POST Logout Pengguna
  app.post('/api/auth/logout', async (request) => {
    const { username, full_name, role } =
      (request.body as { username?: string; full_name?: string; role?: string }) || {};

    let tokenUser: JwtUserPayload | null = null;
    const authHeader = request.headers.authorization;
    if (authHeader) {
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
      if (token && !token.startsWith('jwt-digiwms-')) {
        try {
          tokenUser = jwt.verify(token, JWT_SECRET) as JwtUserPayload;
        } catch {
          // Abaikan token kadaluarsa/tidak valid saat logout
        }
      }
    }

    const actorUsername = tokenUser?.username || username || 'unknown';
    const actorFullName = tokenUser?.full_name || full_name || actorUsername;
    const actorRole = tokenUser?.role || role || 'STAFF';

    if (isPostgresConnected) {
      try {
        const userId = tokenUser?.id && String(tokenUser.id).includes('-') ? String(tokenUser.id) : null;
        await db.query('INSERT INTO audit_logs (user_id, action, payload) VALUES ($1, $2, $3)', [
          userId,
          'USER_LOGOUT',
          JSON.stringify({
            username: actorUsername,
            full_name: actorFullName,
            role: actorRole,
            note: `${actorFullName} keluar dari sesi DIGI WMS (${actorRole})`,
          }),
        ]);
      } catch {
        // Jangan gagalkan logout jika audit insert bermasalah
      }
    } else {
      memoryStore.audit_logs.unshift({
        id: memoryStore.audit_logs.length + 1,
        user_id: Number(tokenUser?.id) || 1,
        user_name: actorFullName,
        action: 'USER_LOGOUT',
        payload: {
          username: actorUsername,
          full_name: actorFullName,
          role: actorRole,
          note: `Logout keluar dari sesi DIGI WMS`,
        },
        created_at: new Date().toISOString(),
      });
    }
    return { status: 'ok', success: true, message: 'Berhasil keluar dari sesi' };
  });

  // 3C. GET Identitas Pengguna Aktif Secara Real-Time (Role, Status Aktif & Custom Permissions)
  app.get('/api/auth/me', { preHandler: [authenticate] }, async (request, reply) => {
    const userId = request.user?.id;
    if (!userId) {
      return reply.code(401).send({ status: 'error', success: false, message: 'Sesi tidak valid.' });
    }

    if (isPostgresConnected) {
      await ensureUserPermissionsColumn();
      const res = await db.query(
        'SELECT id, username, email, full_name, role, is_active, custom_permissions, created_at FROM users WHERE id::text = $1 LIMIT 1',
        [String(userId)]
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ status: 'error', success: false, message: 'User tidak ditemukan' });
      }
      const userRow = res.rows[0];
      return {
        status: 'ok',
        success: true,
        message: 'Identitas pengguna tersinkronisasi dari database',
        data: userRow,
        user: userRow,
        extracted_info: {
          user_id: userRow.id,
          username: userRow.username,
          role: userRow.role,
          full_name: userRow.full_name,
        },
      };
    }

    const memUser = memoryStore.users.find((u) => String(u.id) === String(userId));
    if (!memUser) {
      return reply.code(404).send({ status: 'error', success: false, message: 'User tidak ditemukan' });
    }
    const { password_hash: _p, ...safeMemUser } = memUser;
    return {
      status: 'ok',
      success: true,
      data: safeMemUser,
      user: safeMemUser,
      extracted_info: {
        user_id: safeMemUser.id,
        username: safeMemUser.username,
        role: safeMemUser.role,
        full_name: safeMemUser.full_name,
      },
    };
  });

  // 4. GET Daftar Pengguna (Users)
  app.get('/api/users', async () => {
    if (isPostgresConnected) {
      await ensureUserPermissionsColumn();
      const res = await db.query(
        'SELECT id, username, email, full_name, role, is_active, custom_permissions, created_at FROM users ORDER BY created_at ASC'
      );
      return { status: 'ok', success: true, data: res.rows };
    }
    const safeUsers = memoryStore.users.map(({ password_hash: _p, ...rest }) => rest);
    return { status: 'ok', success: true, data: safeUsers };
  });

  // 5. POST Tambah Pengguna Baru (Manajemen Staf Gudang oleh Admin / Supervisor)
  app.post('/api/users', { preHandler: [authenticate, requireRoles('ADMIN', 'SUPERVISOR')] }, async (request, reply) => {
    const {
      username,
      password = '123456',
      full_name,
      role = 'WAREHOUSE_STAFF',
      custom_permissions,
    } = request.body as {
      username: string;
      password?: string;
      full_name: string;
      role?: string;
      custom_permissions?: UserPermissions | null;
    };

    if (!username || !full_name) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Username dan Nama Lengkap wajib diisi!',
      });
    }

    const actorIsAdmin = String(request.user?.role || '').toUpperCase() === 'ADMIN';
    if (!actorIsAdmin && String(role).toUpperCase() === 'ADMIN') {
      return reply.code(403).send({
        status: 'error',
        success: false,
        message: 'Hanya ADMIN yang dapat mendaftarkan akun dengan role ADMIN.',
      });
    }

    const sanitizedPerms = actorIsAdmin ? sanitizeCustomPermissions(custom_permissions) : null;

    // Hash kata sandi menggunakan bcrypt (10 rounds salt)
    const passwordHash = await bcrypt.hash(password || '123456', 10);

    if (isPostgresConnected) {
      await ensureUserPermissionsColumn();
      const check = await db.query(
        'SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)',
        [username.trim(), `${username.trim()}@digiwms.id`]
      );
      if (check.rows.length > 0) {
        return reply.code(400).send({
          status: 'error',
          success: false,
          message: `Username @${username} sudah terdaftar di sistem!`,
        });
      }

      const res = await db.query(
        `INSERT INTO users (username, email, password_hash, full_name, role, is_active, custom_permissions)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6::jsonb)
         RETURNING id, username, full_name, role, is_active, custom_permissions, created_at`,
        [
          username.trim(),
          `${username.trim()}@digiwms.id`,
          passwordHash,
          full_name.trim(),
          role,
          sanitizedPerms ? JSON.stringify(sanitizedPerms) : null,
        ]
      );
      await db.query('INSERT INTO audit_logs (user_id, action, payload) VALUES ($1, $2, $3)', [
        res.rows[0].id,
        'CREATE_USER',
        JSON.stringify({
          username: username.trim(),
          full_name: full_name.trim(),
          role,
          custom_permissions: sanitizedPerms,
          note: `User dibuat dengan bcrypt password hash${sanitizedPerms ? ' (Hak akses custom)' : ''}`,
        }),
      ]);
      return reply.code(201).send({
        status: 'ok',
        success: true,
        message: `Personel ${full_name} (${role}) berhasil didaftarkan (Password telah di-hash)`,
        data: res.rows[0],
      });
    }

    if (memoryStore.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: `Username @${username} sudah terdaftar!`,
      });
    }

    const newUser: any = {
      id: memoryStore.users.length > 0 ? Math.max(...memoryStore.users.map((u) => u.id)) + 1 : 1,
      username: username.trim(),
      password_hash: passwordHash,
      full_name: full_name.trim(),
      role,
      is_active: true,
      custom_permissions: sanitizedPerms,
      created_at: new Date().toISOString(),
    };
    memoryStore.users.push(newUser);
    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 1,
      user_name: 'Admin / Supervisor',
      action: 'CREATE_USER',
      payload: {
        username: username.trim(),
        full_name: full_name.trim(),
        role,
        custom_permissions: sanitizedPerms,
        note: `Mendaftarkan personel baru: ${full_name} (@${username}) sebagai ${role} (Password di-hash)`,
      },
      created_at: new Date().toISOString(),
    });

    const { password_hash: _pw, ...safeNewUser } = newUser;
    return reply.code(201).send({
      status: 'ok',
      success: true,
      message: `Personel ${full_name} (${role}) berhasil didaftarkan (Password telah di-hash)`,
      data: safeNewUser,
    });
  });

  // 5B. PUT Edit Data Pengguna, Custom Hak Akses & Reset Password
  app.put('/api/users/:id', { preHandler: [authenticate, requireRoles('ADMIN', 'SUPERVISOR')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      full_name?: string;
      role?: string;
      password?: string;
      custom_permissions?: UserPermissions | null;
    };
    const { full_name, role, password } = body;
    const hasCustomPermsField = Object.prototype.hasOwnProperty.call(body, 'custom_permissions');
    const actorIsAdmin = String(request.user?.role || '').toUpperCase() === 'ADMIN';

    if (hasCustomPermsField && !actorIsAdmin) {
      return reply.code(403).send({
        status: 'error',
        success: false,
        message: 'Hanya ADMIN yang dapat mengatur atau mengubah custom hak akses pengguna.',
      });
    }

    let passwordHash: string | undefined;
    if (password && password.trim().length > 0) {
      passwordHash = await bcrypt.hash(password.trim(), 10);
    }

    const sanitizedPerms = hasCustomPermsField
      ? sanitizeCustomPermissions(body.custom_permissions)
      : undefined;

    if (isPostgresConnected) {
      await ensureUserPermissionsColumn();
      const targetCheck = await db.query(
        'SELECT id, role FROM users WHERE id::text = $1 LIMIT 1',
        [id]
      );
      if (targetCheck.rows.length === 0) {
        return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
      }
      const targetRole = String(targetCheck.rows[0].role || '').toUpperCase();
      if (!actorIsAdmin && (targetRole === 'ADMIN' || (role && String(role).toUpperCase() === 'ADMIN'))) {
        return reply.code(403).send({
          status: 'error',
          success: false,
          message: 'Hanya ADMIN yang dapat mengubah akun ADMIN atau menaikkan role menjadi ADMIN.',
        });
      }

      const updates: string[] = ['updated_at = NOW()'];
      const values: any[] = [];
      let idx = 1;

      if (full_name) {
        updates.push(`full_name = $${idx++}`);
        values.push(full_name.trim());
      }
      if (role) {
        updates.push(`role = $${idx++}`);
        values.push(role);
      }
      if (passwordHash) {
        updates.push(`password_hash = $${idx++}`);
        values.push(passwordHash);
      }
      if (hasCustomPermsField) {
        updates.push(`custom_permissions = $${idx++}::jsonb`);
        values.push(sanitizedPerms ? JSON.stringify(sanitizedPerms) : null);
      }

      values.push(id);
      const query = `UPDATE users SET ${updates.join(', ')} WHERE id::text = $${idx} RETURNING id, username, full_name, role, is_active, custom_permissions, created_at`;
      const res = await db.query(query, values);

      if (res.rows.length === 0) {
        return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
      }

      await db.query('INSERT INTO audit_logs (user_id, action, payload) VALUES ($1, $2, $3)', [
        res.rows[0].id,
        'UPDATE_USER',
        JSON.stringify({
          username: res.rows[0].username,
          role: res.rows[0].role,
          password_reset: !!passwordHash,
          custom_permissions_updated: hasCustomPermsField,
          custom_permissions: res.rows[0].custom_permissions,
          note: `Memperbarui profil/hak akses @${res.rows[0].username}${passwordHash ? ' (Password di-reset)' : ''}${hasCustomPermsField ? (sanitizedPerms ? ' (Custom RBAC)' : ' (Reset Default RBAC)') : ''}`,
        }),
      ]);

      return reply.send({
        status: 'ok',
        success: true,
        message: `Data personel ${res.rows[0].full_name} berhasil diperbarui${passwordHash ? ' (Password berhasil di-hash & di-reset)' : ''}`,
        data: res.rows[0],
      });
    }

    const userId = Number(id);
    const target: any = memoryStore.users.find((u) => u.id === userId);
    if (!target) {
      return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
    }

    if (full_name) target.full_name = full_name;
    if (role) target.role = role;
    if (passwordHash) target.password_hash = passwordHash;
    if (hasCustomPermsField) target.custom_permissions = sanitizedPerms ?? null;

    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 1,
      user_name: 'Admin / Supervisor',
      action: 'UPDATE_USER',
      payload: {
        username: target.username,
        role: target.role,
        custom_permissions_updated: hasCustomPermsField,
        note: `Memperbarui profil/hak akses @${target.username} (${target.full_name} - ${target.role})`,
      },
      created_at: new Date().toISOString(),
    });

    const { password_hash: _pw, ...safeUser } = target;
    return reply.send({
      status: 'ok',
      success: true,
      message: `Data personel ${target.full_name} berhasil diperbarui`,
      data: safeUser,
    });
  });

  // 6. PATCH Aktifkan / Nonaktifkan Status Pengguna
  app.patch('/api/users/:id/toggle', { preHandler: [authenticate, requireRoles('ADMIN', 'SUPERVISOR')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    if (String(request.user?.id || '') === String(id)) {
      return reply.code(400).send({
        status: 'error',
        success: false,
        message: 'Tidak dapat menonaktifkan akun yang sedang Anda gunakan!',
      });
    }

    if (isPostgresConnected) {
      await ensureUserPermissionsColumn();
      const targetCheck = await db.query('SELECT role FROM users WHERE id::text = $1 LIMIT 1', [id]);
      if (targetCheck.rows.length === 0) {
        return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
      }
      const actorIsAdmin = String(request.user?.role || '').toUpperCase() === 'ADMIN';
      if (!actorIsAdmin && String(targetCheck.rows[0].role || '').toUpperCase() === 'ADMIN') {
        return reply.code(403).send({
          status: 'error',
          success: false,
          message: 'Hanya ADMIN yang dapat mengaktifkan atau menonaktifkan akun ADMIN.',
        });
      }
      const res = await db.query(
        `UPDATE users SET is_active = NOT is_active WHERE id::text = $1
         RETURNING id, username, full_name, role, is_active, custom_permissions, created_at`,
        [id]
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
      }

      await db.query('INSERT INTO audit_logs (user_id, action, payload) VALUES ($1, $2, $3)', [
        res.rows[0].id,
        'TOGGLE_USER_STATUS',
        JSON.stringify({
          username: res.rows[0].username,
          is_active: res.rows[0].is_active,
          note: `Status akun @${res.rows[0].username} diubah menjadi ${res.rows[0].is_active ? 'AKTIF' : 'NONAKTIF'}`,
        }),
      ]);

      return reply.send({ status: 'ok', success: true, data: res.rows[0] });
    }

    const userId = Number(id);
    const target = memoryStore.users.find((u) => u.id === userId);
    if (target) {
      target.is_active = !target.is_active;
      memoryStore.audit_logs.unshift({
        id: memoryStore.audit_logs.length + 1,
        user_id: 1,
        user_name: 'Admin / Supervisor',
        action: 'TOGGLE_USER_STATUS',
        payload: {
          username: target.username,
          role: target.role,
          is_active: target.is_active,
          note: `Status akun @${target.username} diubah menjadi ${
            target.is_active ? 'AKTIF' : 'NONAKTIF'
          }`,
        },
        created_at: new Date().toISOString(),
      });
    }
    return reply.send({ status: 'ok', success: true, data: target });
  });

  // 6B. DELETE Hapus Pengguna
  app.delete('/api/users/:id', { preHandler: [authenticate, requireRoles('ADMIN', 'SUPERVISOR')] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    if (isPostgresConnected) {
      const res = await db.query(
        `DELETE FROM users WHERE id::text = $1 RETURNING id, username, full_name`,
        [id]
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
      }

      await db.query('INSERT INTO audit_logs (action, payload) VALUES ($1, $2)', [
        'DELETE_USER',
        JSON.stringify({
          deleted_username: res.rows[0].username,
          note: `Menghapus akun personel @${res.rows[0].username} (${res.rows[0].full_name})`,
        }),
      ]);

      return reply.send({
        status: 'ok',
        success: true,
        message: `Akun @${res.rows[0].username} berhasil dihapus`,
        data: res.rows[0],
      });
    }

    const userId = Number(id);
    const idx = memoryStore.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      return reply.code(404).send({ status: 'error', message: 'User tidak ditemukan' });
    }

    const removed = memoryStore.users[idx];
    memoryStore.users.splice(idx, 1);

    memoryStore.audit_logs.unshift({
      id: memoryStore.audit_logs.length + 1,
      user_id: 1,
      user_name: 'Admin / Supervisor',
      action: 'DELETE_USER',
      payload: {
        username: removed.username,
        role: removed.role,
        note: `Menghapus akun personel @${removed.username} (${removed.full_name})`,
      },
      created_at: new Date().toISOString(),
    });

    return reply.send({
      status: 'ok',
      success: true,
      message: `Akun @${removed.username} berhasil dihapus`,
    });
  });

}
