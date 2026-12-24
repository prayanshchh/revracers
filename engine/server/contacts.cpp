#define dtTest dtTestAll
#include "C-api.cpp"
#undef dtTest

bool sdLoneRun();

static const Object *checkedMover = nullptr;
static size_t checkedObjects = 0;
static bool othersApart = false;

static const Object *onlyMover()
{
    const Object *mover = nullptr;
    int movers = 0;
    for (const auto &entry : objectList)
    {
        if (!entry.second->m_dirty)
            continue;
        entry.second->m_dirty = false;
        mover = entry.second;
        movers++;
    }
    return movers == 1 ? mover : nullptr;
}

static DT_Count testAround(const Object *mover)
{
    DT_Count contacts = 0;
    bool passed = false;
    for (const auto &entry : objectList)
    {
        const Object *other = entry.second;
        if (other == mover)
        {
            passed = true;
            continue;
        }
        Encounter pair(passed ? mover : other, passed ? other : mover);
        if (object_test(pair))
            contacts++;
    }
    return contacts;
}

static bool apartWithout(const Object *mover)
{
    for (auto second = objectList.begin(); second != objectList.end(); ++second)
        for (auto first = objectList.begin(); first != second; ++first)
        {
            if (first->second == mover || second->second == mover)
                continue;
            Encounter pair(first->second, second->second);
            if (intersect(*pair.obj1, *pair.obj2, pair.sep_axis))
                return false;
        }
    return true;
}

extern "C" DT_Count dtTest()
{
    const Object *mover = sdLoneRun() ? onlyMover() : nullptr;
    if (mover && (mover != checkedMover || checkedObjects != objectList.size()))
    {
        othersApart = apartWithout(mover);
        checkedObjects = objectList.size();
    }
    checkedMover = mover;
    return mover && othersApart ? testAround(mover) : dtTestAll();
}
