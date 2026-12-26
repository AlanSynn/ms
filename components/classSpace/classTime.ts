/** A save time as short as it can be: the time today, the day before that. */
export const savedTime = (at: number) => {
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
/** A backup may be older or from another day, so its day and time both show, as in Getting Started. */
export const backupTime = (at: number | undefined) => {
  const date = at === undefined ? undefined : new Date(at);
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'time unavailable';
};
