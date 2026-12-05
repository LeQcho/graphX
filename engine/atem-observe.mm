// Read-only Switchers SDK adapter. One helper owns one observation session.
#import <Foundation/Foundation.h>
#include "BMDSwitcherAPI.h"
#include <arpa/inet.h>
#include <chrono>
#include <thread>
#include <cstdio>
#include <atomic>
#include <cstring>

class ProgramChanges final : public IBMDSwitcherMixEffectBlockCallback {
    std::atomic<ULONG> references{1};
public:
    std::atomic<uint64_t> count{0};
    HRESULT QueryInterface(REFIID iid, LPVOID *out) override {
        if (!out) return E_INVALIDARG;
        const auto unknown = CFUUIDGetUUIDBytes(IUnknownUUID);
        if (memcmp(&iid,&unknown,sizeof(iid)) && memcmp(&iid,&IID_IBMDSwitcherMixEffectBlockCallback,sizeof(iid))) {
            *out=nullptr; return E_NOINTERFACE;
        }
        *out=static_cast<IBMDSwitcherMixEffectBlockCallback*>(this); AddRef(); return S_OK;
    }
    ULONG AddRef() override { return ++references; }
    ULONG Release() override {
        const auto remaining=--references;
        if (!remaining) delete this;
        return remaining;
    }
    HRESULT Notify(BMDSwitcherMixEffectBlockEventType event) override {
        if (event==bmdSwitcherMixEffectBlockEventTypeProgramInputChanged) ++count;
        return S_OK;
    }
};

struct ProgramSubscription {
    IBMDSwitcherMixEffectBlock *me;
    ProgramChanges *changes=new ProgramChanges;
    bool valid;
    explicit ProgramSubscription(IBMDSwitcherMixEffectBlock *block) : me(block),valid(me->AddCallback(changes)==S_OK) {}
    ~ProgramSubscription(){ if(valid) me->RemoveCallback(changes); changes->Release(); }
};

template<class T> struct Ref {
    T *p = nullptr;
    Ref() = default;
    Ref(const Ref&) = delete;
    ~Ref() { if (p) p->Release(); }
    T* operator->() const { return p; }
    void** out() { return reinterpret_cast<void**>(&p); }
};

static void printJSON(NSDictionary *snapshot) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:snapshot options:0 error:nil];
    if (!data) return;
    fwrite(data.bytes, 1, data.length, stdout);
    putchar('\n');
    fflush(stdout);
}

static NSArray *inputs(IBMDSwitcher *mixer) {
    Ref<IBMDSwitcherInputIterator> iter;
    if (mixer->CreateIterator(IID_IBMDSwitcherInputIterator, iter.out()) != S_OK) return nil;
    NSMutableArray *list = [NSMutableArray array];
    while (true) {
        Ref<IBMDSwitcherInput> input;
        const HRESULT step = iter->Next(&input.p);
        if (step == S_FALSE) break;
        if (step != S_OK || !input.p) return nil;
        BMDSwitcherInputId id;
        CFStringRef label = nullptr;
        if (input->GetInputId(&id) != S_OK || input->GetLongName(&label) != S_OK || !label) return nil;
        [list addObject:@{@"id":@(id), @"name":CFBridgingRelease(label)}];
    }
    return list;
}

static NSArray *keys(IBMDSwitcher *mixer) {
    Ref<IBMDSwitcherDownstreamKeyIterator> iter;
    if (mixer->CreateIterator(IID_IBMDSwitcherDownstreamKeyIterator,iter.out()) != S_OK) return nil;
    NSMutableArray *result = [NSMutableArray array];
    while (true) {
        Ref<IBMDSwitcherDownstreamKey> key;
        const HRESULT step = iter->Next(&key.p);
        if (step == S_FALSE) break;
        if (step != S_OK || !key.p) return nil;
        bool tie, onAir, moving, mask;
        BMDSwitcherInputId fill, cut;
        if (key->GetTie(&tie) != S_OK || key->GetOnAir(&onAir) != S_OK ||
            key->IsTransitioning(&moving) != S_OK || key->GetInputFill(&fill) != S_OK ||
            key->GetInputCut(&cut) != S_OK || key->GetMasked(&mask) != S_OK) return nil;
        NSMutableDictionary *entry = [@{@"number":@(result.count+1),@"tie":@(tie),@"onAir":@(onAir),
            @"transitioning":@(moving),@"fill":@(fill),@"key":@(cut),@"masked":@(mask)} mutableCopy];
        bool preMultiplied, inverse;
        double clip, gain;
        if (key->GetPreMultiplied(&preMultiplied)==S_OK) entry[@"preMultiplied"]=@(preMultiplied);
        if (key->GetInverse(&inverse)==S_OK) entry[@"inverse"]=@(inverse);
        if (key->GetClip(&clip)==S_OK) entry[@"clip"]=@(clip);
        if (key->GetGain(&gain)==S_OK) entry[@"gain"]=@(gain);
        [result addObject:entry];
    }
    return result;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 2) return 2;
        Ref<IBMDSwitcherDiscovery> discovery;
        discovery.p = CreateBMDSwitcherDiscoveryInstance();
        if (!discovery.p) return 3;
        if (strcmp(argv[1],"--check-sdk") == 0) { printJSON(@{@"sdk":@"available",@"access":@"read-only"}); return 0; }
        in_addr ip;
        if (inet_pton(AF_INET,argv[1],&ip) != 1) return 2;
        Ref<IBMDSwitcher> mixer;
        BMDSwitcherConnectToFailure reason;
        NSString *addr = [NSString stringWithUTF8String:argv[1]];
        if (discovery->ConnectTo((__bridge CFStringRef)addr,&mixer.p,&reason) != S_OK) return 4;
        CFStringRef product = nullptr;
        if (mixer->GetProductName(&product) != S_OK || !product) return 5;
        NSString *model = CFBridgingRelease(product);
        NSString *uniqueId = nil, *effectiveAddress = nil;
        Ref<IBMDSwitcherIdentityInformation> identity;
        if (mixer->QueryInterface(IID_IBMDSwitcherIdentityInformation,identity.out())==S_OK) {
            CFStringRef uid=nullptr, address=nullptr;
            if (identity->GetUniqueId(&uid)==S_OK && uid) uniqueId=CFBridgingRelease(uid);
            if (identity->GetIpAddress(&address)==S_OK && address) effectiveAddress=CFBridgingRelease(address);
        }
        Ref<IBMDSwitcherMixEffectBlockIterator> blocks;
        Ref<IBMDSwitcherMixEffectBlock> me;
        Ref<IBMDSwitcherTransitionParameters> transition;
        if (mixer->CreateIterator(IID_IBMDSwitcherMixEffectBlockIterator,blocks.out()) != S_OK ||
            blocks->Next(&me.p) != S_OK || me->QueryInterface(IID_IBMDSwitcherTransitionParameters,transition.out()) != S_OK) return 5;
        NSArray *sources = inputs(mixer.p);
        if (!sources) return 5;
        ProgramSubscription programEvents(me.p);
        for (;;) {
            @autoreleasepool {
                BMDSwitcherInputId program, preview;
                BMDSwitcherTransitionSelection next;
                bool moving, ftb, fading;
                if (me->GetProgramInput(&program) != S_OK || me->GetPreviewInput(&preview) != S_OK ||
                    me->GetInTransition(&moving) != S_OK || me->GetFadeToBlackFullyBlack(&ftb) != S_OK ||
                    me->GetFadeToBlackInTransition(&fading) != S_OK || transition->GetNextTransitionSelection(&next) != S_OK) return 6;
                bool previewTransition;
                const bool previewKnown=me->GetPreviewTransition(&previewTransition)==S_OK;
                NSArray *dsks = keys(mixer.p);
                if (!dsks) return 6;
                printJSON(@{@"model":model,@"uniqueId":uniqueId ?: NSNull.null,@"address":effectiveAddress ?: NSNull.null,@"me":@1,@"program":@(program),@"preview":@(preview),@"transitioning":@(moving),
                    @"programChangeCount":programEvents.valid?@(programEvents.changes->count.load()):NSNull.null,
                    @"fadeToBlack":@(ftb || fading),@"previewTransition":previewKnown?@(previewTransition):NSNull.null,@"backgroundOnly":@(next == bmdSwitcherTransitionSelectionBackground),
                    @"inputs":sources,@"downstreamKeys":dsks});
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(200));
        }
    }
}
