import { upstream } from '../utils/errors.js';

const BATCH = 50;

/** Danh sách nhóm của tài khoản: [{ id, name, avatar }]. */
export async function listGroups(account) {
  const api = account.requireApi();
  try {
    const ids = Object.keys((await api.getAllGroups()).gridVerMap || {});
    const groups = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const { gridInfoMap = {} } = await api.getGroupInfo(ids.slice(i, i + BATCH));
      for (const [id, g] of Object.entries(gridInfoMap)) {
        groups.push({ id: String(id), name: g.name || '', avatar: g.avt || g.fullAvt || null });
      }
    }
    return groups;
  } catch (e) {
    throw upstream(e);
  }
}
