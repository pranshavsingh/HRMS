import API from "./axios";

export async function previewLegacyDocument(event, id, showPopup) {
  event.preventDefault();
  const tab = window.open("about:blank", "_blank");
  if (!tab) {
    showPopup("Allow pop-ups to preview this document", "error");
    return;
  }
  tab.opener = null;
  try {
    const { data } = await API.post(`/auth/documents/preview/${id}/`);
    const base = new URL(API.defaults.baseURL || "/api", window.location.origin);
    tab.location.replace(new URL(data.url, base));
  } catch (error) {
    tab.close();
    showPopup(error.response?.data?.error || "Unable to preview this document", "error");
  }
}
