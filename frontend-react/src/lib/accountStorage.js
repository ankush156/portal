let owner;
export function selectAccount(id) {
  owner = id == null ? null : String(id);
}
export function accountId() { return owner; }

function scoped(area) {
  const key = name => owner && 'portal.user.' + owner + ':' + name;
  return {
    getItem(name) {
      try { return owner ? globalThis[area].getItem(key(name)) : null; } catch { return null; }
    },
    setItem(name, value) {
      if (!owner) return false;
      try { globalThis[area].setItem(key(name), value); return true; } catch { return false; }
    },
    removeItem(name) {
      try { if (owner) globalThis[area].removeItem(key(name)); } catch {}
    },
  };
}

export const tabStore = scoped('sessionStorage');
export const preferences = scoped('localStorage');
export function endAccount() {
  try {
    const prefix = 'portal.user.' + owner + ':';
    for (const name of Object.keys(sessionStorage)) {
      if (name.startsWith(prefix)) sessionStorage.removeItem(name);
    }
  } catch {}
  selectAccount(null);
}

export function inPeriod(value, period, now = new Date()) {
  const date = new Date(value);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  if (period === 'month') start.setDate(1);
  return Boolean(value) && date >= start && date <= now;
}
