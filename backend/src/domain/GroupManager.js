import { runInTransaction } from '../db/database.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { sanitizeUser } from './AuthService.js';

/**
 * Domain service for Aggregate: Группа (user groups, ownership, membership invariants,
 * and cascade revocation of calendar permissions on group deletion).
 */
export class GroupManager {
  constructor(db) {
    this.db = db;
  }

  requireUserExists(userId) {
    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
    if (!user) {
      throw new NotFoundError('Пользователь не найден');
    }
    return user;
  }

  requireOwnedGroup(actorId, groupId) {
    const group = this.db.prepare('SELECT * FROM groups WHERE id = ?').get(Number(groupId));
    if (!group) {
      throw new NotFoundError('Группа не найдена');
    }
    if (group.owner_id !== Number(actorId)) {
      throw new ForbiddenError('Недостаточно прав: управлять группой может только её владелец');
    }
    return group;
  }

  createGroup(ownerId, { name, description = '', memberIds = [], memberEmails = [] }) {
    this.requireUserExists(ownerId);
    const cleanName = String(name ?? '').trim();
    if (!cleanName) {
      throw new ValidationError('Укажите название группы');
    }

    const dup = this.db
      .prepare('SELECT id, name FROM groups WHERE owner_id = ?')
      .all(Number(ownerId))
      .find((g) => g.name.toLowerCase() === cleanName.toLowerCase());
    if (dup) {
      throw new ConflictError('Группа с таким названием уже существует');
    }

    const resolvedIds = this.resolveMemberIds(ownerId, memberIds, memberEmails);
    const nowIso = new Date().toISOString();

    const groupId = runInTransaction(this.db, () => {
      const info = this.db
        .prepare(
          `INSERT INTO groups (name, description, owner_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(cleanName, String(description ?? '').trim(), Number(ownerId), nowIso, nowIso);

      const newGroupId = Number(info.lastInsertRowid);
      const insertMember = this.db.prepare(
        `INSERT OR IGNORE INTO group_members (group_id, user_id, added_at) VALUES (?, ?, ?)`
      );
      for (const uid of resolvedIds) {
        insertMember.run(newGroupId, uid, nowIso);
      }
      return newGroupId;
    });

    return this.getGroupDetails(ownerId, groupId);
  }

  resolveMemberIds(ownerId, memberIds = [], memberEmails = []) {
    const unique = new Set([Number(ownerId)]);
    for (const id of memberIds) {
      if (id === null || id === undefined || id === '') continue;
      const user = this.requireUserExists(Number(id));
      unique.add(user.id);
    }
    for (const email of memberEmails) {
      const clean = String(email ?? '').trim().toLowerCase();
      if (!clean) continue;
      const user = this.db.prepare('SELECT id FROM users WHERE email = ?').get(clean);
      if (!user) {
        throw new NotFoundError(`Пользователь с email ${clean} не найден`);
      }
      unique.add(user.id);
    }
    return [...unique];
  }

  updateGroup(actorId, groupId, { name, description }) {
    const group = this.requireOwnedGroup(actorId, groupId);
    const cleanName = name !== undefined ? String(name).trim() : group.name;
    if (!cleanName) {
      throw new ValidationError('Укажите название группы');
    }
    if (cleanName.toLowerCase() !== group.name.toLowerCase()) {
      const dup = this.db
        .prepare('SELECT id, name FROM groups WHERE owner_id = ? AND id != ?')
        .all(Number(actorId), group.id)
        .find((g) => g.name.toLowerCase() === cleanName.toLowerCase());
      if (dup) {
        throw new ConflictError('Группа с таким названием уже существует');
      }
    }

    const nextDesc = description !== undefined ? String(description).trim() : group.description;
    this.db
      .prepare('UPDATE groups SET name = ?, description = ?, updated_at = ? WHERE id = ?')
      .run(cleanName, nextDesc, new Date().toISOString(), group.id);

    return this.getGroupDetails(actorId, group.id);
  }

  addMember(actorId, groupId, { userId, email }) {
    const group = this.requireOwnedGroup(actorId, groupId);
    let target = null;
    if (userId) {
      target = this.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
    } else if (email) {
      target = this.db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
    }
    if (!target) {
      throw new NotFoundError('Пользователь не найден');
    }

    const already = this.db
      .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
      .get(group.id, target.id);
    if (already) {
      throw new ConflictError('Пользователь уже состоит в этой группе');
    }

    this.db
      .prepare('INSERT INTO group_members (group_id, user_id, added_at) VALUES (?, ?, ?)')
      .run(group.id, target.id, new Date().toISOString());

    return this.getGroupDetails(actorId, group.id);
  }

  removeMember(actorId, groupId, targetUserId) {
    const group = this.requireOwnedGroup(actorId, groupId);
    const uid = Number(targetUserId);
    if (uid === group.owner_id) {
      throw new ValidationError('Владелец не может быть исключен из группы');
    }
    const info = this.db
      .prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?')
      .run(group.id, uid);
    if (info.changes === 0) {
      throw new NotFoundError('Участник не найден в группе');
    }
    return this.getGroupDetails(actorId, group.id);
  }

  /**
   * Deletes group and triggers Lab 4 rule: revokes any calendar permissions granted to that group.
   */
  deleteGroup(actorId, groupId) {
    const group = this.requireOwnedGroup(actorId, groupId);
    runInTransaction(this.db, () => {
      this.db.prepare('DELETE FROM calendar_permissions WHERE group_id = ?').run(group.id);
      this.db.prepare('DELETE FROM group_members WHERE group_id = ?').run(group.id);
      this.db.prepare('DELETE FROM groups WHERE id = ?').run(group.id);
    });
    return { deletedId: group.id };
  }

  getGroupDetails(actorId, groupId) {
    const group = this.db.prepare('SELECT * FROM groups WHERE id = ?').get(Number(groupId));
    if (!group) {
      throw new NotFoundError('Группа не найдена');
    }
    const isMember = this.db
      .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
      .get(group.id, Number(actorId));
    if (group.owner_id !== Number(actorId) && !isMember) {
      throw new ForbiddenError('Нет доступа к этой группе');
    }

    const members = this.db
      .prepare(
        `SELECT u.*, gm.added_at
         FROM group_members gm
         JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = ?
         ORDER BY (u.id = ?) DESC, u.name ASC`
      )
      .all(group.id, group.owner_id)
      .map((row) => ({
        ...sanitizeUser(row),
        added_at: row.added_at,
        is_owner: row.id === group.owner_id,
      }));

    return {
      ...group,
      is_owner: group.owner_id === Number(actorId),
      members,
    };
  }

  listUserGroups(userId) {
    const uid = Number(userId);
    const groups = this.db
      .prepare(
        `SELECT DISTINCT g.*,
                (SELECT COUNT(*) FROM group_members gm2 WHERE gm2.group_id = g.id) AS member_count,
                u.name AS owner_name, u.lastname AS owner_lastname
         FROM groups g
         JOIN users u ON u.id = g.owner_id
         LEFT JOIN group_members gm ON gm.group_id = g.id
         WHERE g.owner_id = ? OR gm.user_id = ?
         ORDER BY g.created_at DESC`
      )
      .all(uid, uid);

    return groups.map((g) => this.getGroupDetails(uid, g.id));
  }
}
