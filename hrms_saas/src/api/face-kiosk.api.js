import API from "./axios";

export const faceKioskApi = {
  // Face Profiles & Kiosk PINs
  async listFaceProfiles() {
    const res = await API.get("/v1/workforce/face-profiles");
    return res.data;
  },
  async getFaceProfile(userId) {
    const res = await API.get(`/v1/workforce/face-profiles/${userId}`);
    return res.data;
  },
  async enrollFace(userId, payload) {
    const res = await API.post(`/v1/workforce/face-profiles/${userId}`, payload);
    return res.data;
  },
  async revokeFace(userId, reason) {
    const res = await API.delete(`/v1/workforce/face-profiles/${userId}`, { data: { reason } });
    return res.data;
  },
  async setEmployeePin(userId, pin) {
    const res = await API.post(`/v1/workforce/face-profiles/${userId}/pin`, { pin });
    return res.data;
  },
  async revokeEmployeePin(userId) {
    const res = await API.delete(`/v1/workforce/face-profiles/${userId}/pin`);
    return res.data;
  },

  // Kiosk Devices
  async listKiosks() {
    const res = await API.get("/v1/workforce/kiosks");
    return res.data;
  },
  async createKiosk(payload) {
    const res = await API.post("/v1/workforce/kiosks", payload);
    return res.data;
  },
  async updateKiosk(id, payload) {
    const res = await API.patch(`/v1/workforce/kiosks/${id}`, payload);
    return res.data;
  },
  async revokeKiosk(id) {
    const res = await API.post(`/v1/workforce/kiosks/${id}/revoke`);
    return res.data;
  },
  async generatePairingCode(id) {
    const res = await API.post(`/v1/workforce/kiosks/${id}/pairing-code`);
    return res.data;
  },
  async getKioskAudit(id) {
    const res = await API.get(`/v1/workforce/kiosks/${id}/audit`);
    return res.data;
  },
};

export default faceKioskApi;
