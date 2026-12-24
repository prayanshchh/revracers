#ifndef SD_WEB_ENTRY_ROAD_H
#define SD_WEB_ENTRY_ROAD_H

#include <vector>
#include <track.h>

void sdEntryRoadInit(tTrack *track);
bool sdEntryRoadSpans(double distance);
double sdEntryRoadEdge(double distance);
bool sdEntryRoadSegment(const tTrackSeg *seg);
std::vector<tTrackSeg *> sdEntryRoadSegments();
bool sdEntryRoadLocal(tdble x, tdble y, tTrkLocPos *p, int type);
tTrackSeg *sdEntryRoadBeside(tTrackSeg *seg);
bool sdEntryRoadPlace(double distance, double lateral, tTrkLocPos *p);
double sdEntryRoadStretch(const tTrkLocPos &p);
double sdEntryRoadScale(double distance, double lateral);
double sdEntryRoadExtra(double from, double run);

#endif
