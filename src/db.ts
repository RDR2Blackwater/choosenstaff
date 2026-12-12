import Dexie, { type Table } from 'dexie'

export interface GroupRecord {
  id: string
  groupId: string
  name: string
  currentHolderId: string | null
  createdAt: string
  dataVersion: number
  lastSnapshotId: string | null
}

export interface Member {
  id: string
  name: string
  order: number
  createdAt: string
}

export interface HandoverRecord {
  id: string
  fromMemberId: string | null
  fromName: string | null
  toMemberId: string
  toName: string
  createdAt: string
  note: string
}

export interface AppData {
  group: GroupRecord
  members: Member[]
  handovers: HandoverRecord[]
}

export interface BackupFile {
  format: 'chosen-staff-backup'
  schemaVersion: 1
  groupId: string
  snapshotId: string
  previousSnapshotId: string | null
  exportedAt: string
  data: AppData
}

class ChosenStaffDatabase extends Dexie {
  groups!: Table<GroupRecord, string>
  members!: Table<Member, string>
  handovers!: Table<HandoverRecord, string>
  importedSnapshots!: Table<{ id: string; importedAt: string }, string>

  constructor() {
    super('chosen-staff')
    this.version(1).stores({
      groups: 'id',
      members: 'id, order',
      handovers: 'id, createdAt, toMemberId',
      importedSnapshots: 'id',
    })
  }
}

const database = new ChosenStaffDatabase()
const groupKey = 'active'

export async function getAppData(): Promise<AppData> {
  const group = await database.transaction('rw', database.groups, async () => {
    const existing = await database.groups.get(groupKey)
    if (existing) return existing
    const created: GroupRecord = {
      id: groupKey,
      groupId: crypto.randomUUID(),
      name: '我的冒险团',
      currentHolderId: null,
      createdAt: new Date().toISOString(),
      dataVersion: 1,
      lastSnapshotId: null,
    }
    await database.groups.add(created)
    return created
  })
  const [members, handovers] = await Promise.all([
    database.members.orderBy('order').toArray(),
    database.handovers.orderBy('createdAt').reverse().toArray(),
  ])
  return { group, members, handovers }
}

export async function addMember(name: string): Promise<void> {
  await database.transaction('rw', database.groups, database.members, async () => {
    const members = await database.members.orderBy('order').toArray()
    const member: Member = {
      id: crypto.randomUUID(),
      name,
      order: members.length,
      createdAt: new Date().toISOString(),
    }
    await database.members.add(member)
    const group = await database.groups.get(groupKey)
    if (group && !group.currentHolderId) {
      await database.groups.put({ ...group, currentHolderId: member.id })
    }
  })
}

export async function updateMember(member: Member): Promise<void> {
  await database.members.put(member)
}

export async function deleteMember(memberId: string): Promise<void> {
  await database.transaction('rw', database.groups, database.members, database.handovers, async () => {
    const [group, members] = await Promise.all([
      database.groups.get(groupKey),
      database.members.orderBy('order').toArray(),
    ])
    const index = members.findIndex((member) => member.id === memberId)
    if (index < 0) throw new Error('找不到这位成员，数据可能已变化。')
    const member = members[index]
    const remaining = members.filter((candidate) => candidate.id !== memberId)
    await database.members.delete(memberId)
    await Promise.all(remaining.map((candidate, order) => database.members.update(candidate.id, { order })))

    if (group?.currentHolderId === memberId) {
      const replacement = remaining.length ? remaining[index % remaining.length] : undefined
      const now = new Date().toISOString()
      if (replacement) {
        await database.handovers.add({
          id: crypto.randomUUID(),
          fromMemberId: memberId,
          fromName: member.name,
          toMemberId: replacement.id,
          toName: replacement.name,
          createdAt: now,
          note: '因成员移出轮值名单而调整',
        })
      }
      await database.groups.put({ ...group, currentHolderId: replacement?.id ?? null })
    }
  })
}

export async function reorderMembers(memberIds: string[]): Promise<void> {
  await database.transaction('rw', database.members, async () => {
    const members = await database.members.toArray()
    if (members.length !== memberIds.length || new Set(memberIds).size !== members.length) {
      throw new Error('轮值名单已变化，请刷新后重试。')
    }
    const existingIds = new Set(members.map((member) => member.id))
    if (memberIds.some((id) => !existingIds.has(id))) {
      throw new Error('轮值名单已变化，请刷新后重试。')
    }
    await Promise.all(memberIds.map((id, order) => database.members.update(id, { order })))
  })
}

export async function updateGroupName(name: string): Promise<void> {
  const group = await database.groups.get(groupKey)
  if (!group) throw new Error('群组数据尚未初始化。')
  await database.groups.put({ ...group, name })
}

export async function recordHandover(toMemberId: string): Promise<void> {
  await database.transaction('rw', database.groups, database.members, database.handovers, async () => {
    const [group, members] = await Promise.all([
      database.groups.get(groupKey),
      database.members.orderBy('order').toArray(),
    ])
    if (!group) throw new Error('群组数据尚未初始化。')
    const from = members.find((member) => member.id === group.currentHolderId)
    const to = members.find((member) => member.id === toMemberId)
    if (!to) throw new Error('下一位持有者已不在轮值名单中。')
    if (from?.id === to.id) throw new Error('只有一位成员，暂时无法交接给下一位。')
    await database.handovers.add({
      id: crypto.randomUUID(),
      fromMemberId: from?.id ?? null,
      fromName: from?.name ?? null,
      toMemberId: to.id,
      toName: to.name,
      createdAt: new Date().toISOString(),
      note: '',
    })
    await database.groups.put({ ...group, currentHolderId: to.id })
  })
}

export async function exportBackup(): Promise<BackupFile> {
  return database.transaction('rw', database.groups, database.members, database.handovers, async () => {
    const group = await database.groups.get(groupKey)
    if (!group) throw new Error('群组数据尚未初始化。')
    const snapshotId = crypto.randomUUID()
    const nextGroup = {
      ...group,
      dataVersion: group.dataVersion + 1,
      lastSnapshotId: snapshotId,
    }
    await database.groups.put(nextGroup)
    const [members, handovers] = await Promise.all([
      database.members.orderBy('order').toArray(),
      database.handovers.orderBy('createdAt').reverse().toArray(),
    ])
    return {
      format: 'chosen-staff-backup',
      schemaVersion: 1,
      groupId: group.groupId,
      snapshotId,
      previousSnapshotId: group.lastSnapshotId,
      exportedAt: new Date().toISOString(),
      data: { group: nextGroup, members, handovers },
    }
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMember(value: unknown): value is Member {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.name === 'string' && value.name.trim().length > 0
    && Number.isInteger(value.order) && Number(value.order) >= 0
    && typeof value.createdAt === 'string'
}

function isHandover(value: unknown): value is HandoverRecord {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0
    && (typeof value.fromMemberId === 'string' || value.fromMemberId === null)
    && (typeof value.fromName === 'string' || value.fromName === null)
    && typeof value.toMemberId === 'string' && value.toMemberId.length > 0
    && typeof value.toName === 'string' && value.toName.trim().length > 0
    && typeof value.createdAt === 'string'
    && typeof value.note === 'string'
}

function parseBackup(text: string): BackupFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('备份文件不是有效的 JSON。')
  }
  if (!isRecord(parsed) || parsed.format !== 'chosen-staff-backup') {
    throw new Error('这不是《选定之杖》的备份文件。')
  }
  if (parsed.schemaVersion !== 1) {
    throw new Error(`不支持的数据格式版本：${String(parsed.schemaVersion)}。`)
  }
  const data = parsed.data
  if (
    typeof parsed.groupId !== 'string' || !parsed.groupId
    || typeof parsed.snapshotId !== 'string' || !parsed.snapshotId
    || typeof parsed.exportedAt !== 'string'
    || (typeof parsed.previousSnapshotId !== 'string' && parsed.previousSnapshotId !== null)
    || !isRecord(data)
    || !isRecord(data.group)
    || data.group.id !== groupKey
    || typeof data.group.groupId !== 'string' || !data.group.groupId
    || typeof data.group.name !== 'string' || !data.group.name.trim()
    || (typeof data.group.currentHolderId !== 'string' && data.group.currentHolderId !== null)
    || typeof data.group.createdAt !== 'string'
    || !Number.isInteger(data.group.dataVersion) || Number(data.group.dataVersion) < 1
    || (typeof data.group.lastSnapshotId !== 'string' && data.group.lastSnapshotId !== null)
    || !Array.isArray(data.members)
    || !data.members.every(isMember)
    || !Array.isArray(data.handovers)
    || !data.handovers.every(isHandover)
  ) {
    throw new Error('备份内容不完整或结构不受支持，未修改本地数据。')
  }
  if (data.group.groupId !== parsed.groupId) {
    throw new Error('备份中的群组 ID 不一致，文件可能已损坏。')
  }
  const memberIds = new Set(data.members.map((member) => member.id))
  if (memberIds.size !== data.members.length) throw new Error('备份包含重复成员 ID。')
  const memberOrders = data.members.map((member) => member.order).sort((a, b) => a - b)
  if (memberOrders.some((order, index) => order !== index)) {
    throw new Error('备份中的轮值顺序无效。')
  }
  const handoverIds = new Set(data.handovers.map((handover) => handover.id))
  if (handoverIds.size !== data.handovers.length) throw new Error('备份包含重复交接记录 ID。')
  if (data.group.currentHolderId && !memberIds.has(data.group.currentHolderId)) {
    throw new Error('备份中的当前持有者不在成员名单中。')
  }
  return parsed as unknown as BackupFile
}

export async function importBackup(text: string): Promise<void> {
  const backup = parseBackup(text)
  await database.transaction(
    'rw',
    database.groups,
    database.members,
    database.handovers,
    database.importedSnapshots,
    async () => {
      if (await database.importedSnapshots.get(backup.snapshotId)) {
        throw new Error('这份备份已经导入过，无需重复导入。')
      }
      const [currentGroup, currentMembers, currentHandovers] = await Promise.all([
        database.groups.get(groupKey),
        database.members.count(),
        database.handovers.count(),
      ])
      const isEmptyWorkspace = currentGroup
        && currentMembers === 0
        && currentHandovers === 0
        && currentGroup.lastSnapshotId === null
      if (currentGroup && currentGroup.groupId !== backup.groupId && !isEmptyWorkspace) {
        throw new Error('此设备已保存另一个冒险团的数据。请先备份或清理后再导入。')
      }
      if (currentGroup?.lastSnapshotId === backup.snapshotId) {
        throw new Error('这份备份已经是当前版本，无需重复恢复。')
      }
      await database.members.clear()
      await database.handovers.clear()
      await database.members.bulkAdd(backup.data.members)
      await database.handovers.bulkAdd(backup.data.handovers)
      await database.groups.put(backup.data.group)
      await database.importedSnapshots.add({
        id: backup.snapshotId,
        importedAt: new Date().toISOString(),
      })
    },
  )
}
