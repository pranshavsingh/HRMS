import API from "./axios";

export const timeHolidaysApi = {
  async list(params) {
    const response = await API.get("/v1/workforce/time-holidays", { params });
    return response.data;
  },
  async get(id, params) {
    const response = await API.get(`/v1/workforce/time-holidays/${id}`, { params });
    return response.data;
  },
  async create(data, params) {
    const response = await API.post("/v1/workforce/time-holidays", data, { params });
    return response.data;
  },
  async update(id, data, params) {
    const response = await API.patch(`/v1/workforce/time-holidays/${id}`, data, { params });
    return response.data;
  },
  async publish(id, params) {
    const response = await API.post(`/v1/workforce/time-holidays/${id}/publish`, {}, { params });
    return response.data;
  },
  async schedule(id, data, params) {
    const response = await API.post(`/v1/workforce/time-holidays/${id}/schedule`, data, { params });
    return response.data;
  },
  async cancel(id, cancellation_reason, params) {
    const response = await API.post(`/v1/workforce/time-holidays/${id}/cancel`, { cancellation_reason }, { params });
    return response.data;
  },
  async auditHistory(id, params) {
    const response = await API.get(`/v1/workforce/time-holidays/${id}/audit`, { params });
    return response.data;
  },
  async listSites(params) {
    const response = await API.get("/v1/workforce/sites", { params });
    return response.data;
  },
};

export default timeHolidaysApi;
