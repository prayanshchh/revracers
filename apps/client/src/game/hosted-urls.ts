export function hostedPath(
  input: string,
  site: string,
  server: string,
): string {
  if (!input.startsWith("/") || input.startsWith("//")) return input;
  if (input.startsWith("/api/")) return `${server}${input}`;
  return `${site}${input.slice(1)}`;
}

export function hostedSocket(address: string, server: string): string {
  const url = new URL(address);
  if (!url.pathname.startsWith("/api/")) return address;
  const home = new URL(server);
  url.protocol = home.protocol === "http:" ? "ws:" : "wss:";
  url.host = home.host;
  return url.href;
}

export function rehomeSizes(
  sizes: Record<string, number>,
  site: string,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(sizes).map(([path, size]) => [
      `${site}${path.slice(1)}`,
      size,
    ]),
  );
}
