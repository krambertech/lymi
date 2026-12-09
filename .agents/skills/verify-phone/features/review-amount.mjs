export const title = "How much to review";

export async function env({ api }) {
  const { recallLevel, tunedSchedule } = await api("/api/settings");
  if (recallLevel !== 0.9) throw new Error(`The persona starts at recall level ${recallLevel}`);
  if (tunedSchedule === false) throw new Error("The persona starts with Adapt to my memory off");
  const zone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const forecast = await api(`/api/review/forecast?tz=${zone}`);
  const balanced = Math.round(forecast.levels.find((l) => l.recallLevel === 0.9)?.average ?? 0);
  return { PER_DAY: balanced > 0 ? `About ${balanced} a day` : "" };
}

/** The level and the switch reached the account. */
export async function check({ api, poll }) {
  return poll(async () => {
    const { recallLevel, tunedSchedule } = await api("/api/settings");
    if (recallLevel !== 0.95 || tunedSchedule !== false)
      throw new Error(`Stored recallLevel ${recallLevel}, tunedSchedule ${tunedSchedule}`);
    return { recallLevel, tunedSchedule };
  });
}
