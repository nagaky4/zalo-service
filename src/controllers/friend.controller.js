import * as friendService from '../services/friend.service.js';
import { ok } from '../utils/response.js';

export async function index(req, res) {
  ok(res, await friendService.listFriends(req.account));
}
