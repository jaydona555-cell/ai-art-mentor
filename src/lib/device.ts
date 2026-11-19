const KEY = "atelier_device_id_v1";

/** Stable per-browser id used to save progress to the cloud without accounts. Call only in the browser. */
export function getDeviceId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}
