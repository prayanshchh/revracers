import { buildUpVenue } from "./buildup-venues.ts";
import { lapDistance, outlineSvg } from "./circuit-outline.ts";
import { el } from "./dom.ts";
import { clockText, startHour } from "./event-art.ts";
import { flagUrl } from "./flags.ts";
import type { LoadCard } from "./load-show.ts";
import { type Settings, trackName, tracks, weatherOf } from "./settings.ts";

export function loadCard(settings: Settings): LoadCard {
  const track = tracks.find((each) => each.id === settings.track) ?? tracks[0];
  const venue = buildUpVenue(track.id);
  const title = el("div", "show-card");
  const event = el("p", "show-event");
  const flag = el("img", "flag");
  flag.src = flagUrl(venue.country);
  flag.alt = "";
  event.append(flag, el("b", "", venue.event));
  const facts = el("p", "show-facts");
  const hour = startHour(settings.timeOfDay, track.hour, new Date());
  facts.append(
    el("span", "", lapDistance(track.id)),
    el("span", "", `${String(venue.turns)} Turns`),
    el("span", "", weatherOf(settings).label),
    ...(hour === null ? [] : [el("span", "", clockText(hour))]),
  );
  title.append(event, el("h2", "", trackName(track)), facts);
  return {
    track: track.id,
    title,
    outline: outlineSvg(track.id, "show-map"),
  };
}
