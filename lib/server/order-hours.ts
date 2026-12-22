import "server-only";

// El reloj del servidor manda aunque el cliente esté en otra zona horaria.
const localTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Chihuahua",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const MINUTE = 60_000;
const ONLINE_FROM = (22 * 60 + 30) * MINUTE;
const DAY = 24 * 60 * MINUTE;

export function orderHours(now = Date.now()) {
  const [hours, minutes, seconds] = localTime.format(now).split(":").map(Number);
  const elapsed = ((hours * 60 + minutes) * 60 + seconds) * 1000 + now % 1000;
  const midnight = now - elapsed;
  return {
    midnight,
    onlineAt: midnight + ONLINE_FROM,
    closesAt: midnight + DAY,
    onlineRequired: elapsed >= ONLINE_FROM,
    // El día operativo de Dogos cambia a las 06:00. El turno de madrugada
    // pertenece al día anterior y ya terminó su ventana de venta por internet.
    afterClose: hours < 6,
  };
}
