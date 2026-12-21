// Small helpers for the hooks-site page.
export function formatDate(date) {
  const d = new Date(date);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(d.getUTCDate()).padStart(2, "0");
  return day + " " + months[d.getUTCMonth()] + " " + d.getUTCFullYear();
}
