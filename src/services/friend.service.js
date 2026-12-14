import { upstream } from '../utils/errors.js';

export async function listFriends(account) {
  const api = account.requireApi();
  let friends;
  try {
    friends = await api.getAllFriends();
  } catch (e) {
    throw upstream(e);
  }
  return friends.map((f) => ({
    id: String(f.userId),
    name: f.displayName || f.zaloName || '',
    avatar: f.avatar || null,
  }));
}
