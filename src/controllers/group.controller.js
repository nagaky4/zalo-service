import * as groupService from '../services/group.service.js';
import { ok } from '../utils/response.js';

export async function index(req, res) {
  ok(res, await groupService.listGroups(req.account));
}
