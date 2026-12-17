import { FastifyRequest, FastifyReply } from 'fastify';
import jwt from 'jsonwebtoken';
import { db, isPostgresConnected, memoryStore } from '../config/db';

const JWT_SECRET = process.env.JWT_SECRET || 'digiwms-rahasia-super-aman-2026';

export type PermissionLevel = 'full' | 'view' | 'none';
export type PermissionValue = PermissionLevel | boolean;

export interface UserPermissions {
  gudang?: PermissionValue;
  pos?: PermissionValue;
  gate?: PermissionValue;
  aset?: PermissionValue;
  laporan?: PermissionValue;
  laporanAset?: PermissionValue;
  adminUser?: PermissionValue;
}

function normalizeAdminLevel(val: PermissionValue | undefined): PermissionLevel | null {
  if (val === undefined || val === null) return null;
  if (val === true || String(val).toLowerCase() === 'full') return 'full';
  if (String(val).toLowerCase() === 'view') return 'view';
  return 'none';
}

export interface JwtUserPayload {
  id: string | number;
  username: string;
  role: string;
  full_name?: string;
  email?: string;
  custom_permissions?: UserPermissions | null;
}

// Menambahkan properti .user ke FastifyRequest secara type-safe
declare module 'fastify' {
  interface FastifyRequest {
    user?: JwtUserPayload;
  }
}

/**
 * 1. Membuat JWT Token Resmi setelah login berhasil
 */
export function generateToken(payload: JwtUserPayload): string {
  return jwt.sign(
    {
      id: payload.id,
      username: payload.username,
      role: payload.role,
      full_name: payload.full_name,
      email: payload.email,
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/**
 * 2. Middleware Autentikasi JWT (preHandler Fastify)
 * Mengambil token dari header "Authorization: Bearer <token>",
 * memverifikasi keabsahan JWT, menempelkan identitas ke request.user,
 * dan memverifikasi status aktif + custom_permissions secara live dari database.
 */
export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  try {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
      return reply.code(401).send({
        status: 'error',
        message: 'Akses ditolak: Header Authorization tidak ditemukan.',
      });
    }

    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : authHeader.trim();

    if (!token) {
      return reply.code(401).send({
        status: 'error',
        message: 'Akses ditolak: Token JWT kosong.',
      });
    }

    // Dukungan transisi untuk format token prototipe awal (jwt-digiwms-<id>-<time>)
    if (token.startsWith('jwt-digiwms-')) {
      const parts = token.split('-');
      const userId = parts[2] || '1';
      request.user = {
        id: userId,
        username: 'user.active',
        role: 'SUPERVISOR',
        full_name: 'User Sesi Aktif',
      };
      return;
    }

    // Verifikasi tanda tangan kriptografis JWT standar
    const decoded = jwt.verify(token, JWT_SECRET) as JwtUserPayload;

    if (isPostgresConnected && decoded?.id !== undefined && decoded?.id !== null) {
      let liveRow: { role: string; is_active: boolean; custom_permissions?: UserPermissions | null } | null = null;
      try {
        const res = await db.query(
          'SELECT role, is_active, custom_permissions FROM users WHERE id::text = $1 LIMIT 1',
          [String(decoded.id)]
        );
        if (res.rows.length > 0) liveRow = res.rows[0];
      } catch {
        // Fallback jika kolom custom_permissions belum tersedia
        const res = await db.query(
          'SELECT role, is_active FROM users WHERE id::text = $1 LIMIT 1',
          [String(decoded.id)]
        );
        if (res.rows.length > 0) liveRow = res.rows[0];
      }

      if (liveRow) {
        if (!liveRow.is_active) {
          return reply.code(403).send({
            status: 'error',
            code: 'ACCOUNT_DISABLED',
            message: 'Akun Anda telah dinonaktifkan oleh Admin. Silakan hubungi administrator.',
          });
        }
        decoded.role = liveRow.role;
        decoded.custom_permissions = liveRow.custom_permissions || null;
      }
    } else if (!isPostgresConnected && decoded?.id !== undefined && decoded?.id !== null) {
      const memUser = memoryStore.users.find((u) => String(u.id) === String(decoded.id));
      if (memUser) {
        if (!memUser.is_active) {
          return reply.code(403).send({
            status: 'error',
            code: 'ACCOUNT_DISABLED',
            message: 'Akun Anda telah dinonaktifkan oleh Admin. Silakan hubungi administrator.',
          });
        }
        decoded.role = memUser.role;
        decoded.custom_permissions = (memUser as any).custom_permissions || null;
      }
    }

    request.user = decoded;
  } catch (err: any) {
    return reply.code(401).send({
      status: 'error',
      message: 'Sesi kedaluwarsa atau token JWT tidak valid. Silakan login kembali.',
      error: err?.message,
    });
  }
}

/**
 * 3. Middleware Penjaga Hak Akses (RBAC Guard)
 * Memastikan pengguna memiliki salah satu role atau custom_permissions yang diizinkan.
 */
export function requireRoles(...allowedRoles: string[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.code(401).send({
        status: 'error',
        message: 'Pengguna belum terautentikasi.',
      });
    }

    const userRole = String(request.user.role || '').toUpperCase();
    if (userRole === 'ADMIN') {
      return;
    }

    const normalizedAllowed = allowedRoles.map((r) => r.toUpperCase());
    const customPerms = request.user.custom_permissions;

    // Jika endpoint hanya untuk ADMIN/SUPERVISOR (manajemen user & pengaturan)
    const isAdminSupervisorOnly =
      normalizedAllowed.length > 0 &&
      normalizedAllowed.every((r) => r === 'ADMIN' || r === 'SUPERVISOR');

    if (isAdminSupervisorOnly) {
      const adminLevel = normalizeAdminLevel(customPerms?.adminUser);
      if (adminLevel !== null) {
        if (adminLevel === 'full' && normalizedAllowed.includes('SUPERVISOR')) {
          return;
        }
        if (adminLevel !== 'full' && userRole === 'SUPERVISOR') {
          return reply.code(403).send({
            status: 'error',
            message: 'Akses ditolak (RBAC Custom): Admin telah membatasi akses Manajemen User/Pengaturan untuk akun Anda.',
          });
        }
      }
    }

    const hasPermission = normalizedAllowed.some((r) => r === userRole);

    if (!hasPermission) {
      return reply.code(403).send({
        status: 'error',
        message: `Akses ditolak (RBAC): Role '${request.user.role}' tidak memiliki izin untuk operasi ini.`,
      });
    }
  };
}


