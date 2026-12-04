// Calendar geometry is known before the attendance API responds.
export function monthDates(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return [];
  const [year, number] = month.split("-").map(Number);
  if (number < 1 || number > 12) return [];
  return Array.from({ length: new Date(Date.UTC(year, number, 0)).getUTCDate() }, (_, index) => {
    const day = index + 1;
    const weekday = new Date(Date.UTC(year, number - 1, day)).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
    return { date: `${month}-${String(day).padStart(2, "0")}`, day, weekday };
  });
}
