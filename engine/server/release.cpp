#include <cstdlib>
#include <cstring>
#include <tgf.h>
#include <track.h>
#include <raceman.h>

extern tRmInfo *ReInfo;

static bool namesKept = false;

static void keepSegmentName(tTrackSeg *seg)
{
    char *old = seg->name;
    if (!old)
        return;
    char *copy = strdup(old);
    seg->name = copy;
    for (tTrackSeg *side = seg->lside; side; side = side->lside)
        if (side->name == old)
            side->name = copy;
    for (tTrackSeg *side = seg->rside; side; side = side->rside)
        if (side->name == old)
            side->name = copy;
}

template <typename T>
static void keep(T *&text)
{
    if (text)
        text = (T *)strdup(text);
}

static void keepSegmentNames(tTrack *track)
{
    if (namesKept)
        return;
    namesKept = true;
    tTrackSeg *seg = track->seg;
    for (int i = 0; i < track->nseg; i++, seg = seg->next)
        keepSegmentName(seg);
    for (tTrackSurface *surface = track->surfaces; surface; surface = surface->next)
        keep(surface->material);
}

static void releaseTrackParams()
{
    tTrack *track = ReInfo ? ReInfo->track : nullptr;
    if (!track || !track->params)
        return;
    keepSegmentNames(track);
    keep(track->name);
    keep(track->descr);
    keep(track->authors);
    keep(track->email);
    keep(track->copyright);
    keep(track->category);
    keep(track->subcategory);
    keep(track->local.station);
    keep(track->graphic.model3d);
    keep(track->graphic.background);
    GfParmReleaseHandle(track->params);
    track->params = nullptr;
}

extern "C" int __real_moduleWelcome(const tModWelcomeIn *welcomeIn, tModWelcomeOut *welcomeOut);

extern "C" int __wrap_moduleWelcome(const tModWelcomeIn *welcomeIn, tModWelcomeOut *welcomeOut)
{
    releaseTrackParams();
    return __real_moduleWelcome(welcomeIn, welcomeOut);
}

extern "C" void __real__Z12sdGravelInitP5Track(tTrack *track);

extern "C" void __wrap__Z12sdGravelInitP5Track(tTrack *track)
{
    keepSegmentNames(track);
    GfParmListClean(track->params, TRK_SECT_MAIN "/" TRK_LST_SEGMENTS);
    __real__Z12sdGravelInitP5Track(track);
}
