/** Envelope JSON thống nhất: { success: true, data? } */
export const ok = (res, data) => res.json({ success: true, data });
