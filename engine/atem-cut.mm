// Isolated rehearsal helper. Only --bench-cut opens a connection. --check-guards is offline.
#import <Foundation/Foundation.h>
#include "BMDSwitcherAPI.h"
#include <arpa/inet.h>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fcntl.h>
#include <unistd.h>
#include <thread>

template<class T> struct Ref {
    T* p = nullptr;
    Ref() = default;
    Ref(const Ref&) = delete;
    ~Ref() { if (p) p->Release(); }
    T* operator->() const { return p; }
    void** out() { return reinterpret_cast<void**>(&p); }
};

static int reply(NSString* status, NSString* reason, NSDictionary* detail = nil) {
    NSMutableDictionary* value = [@{@"state":status, @"reason":reason} mutableCopy];
    if (detail) [value addEntriesFromDictionary:detail];
    NSData* bytes = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
    fwrite(bytes.bytes,1,bytes.length,stdout); putchar('\n'); fflush(stdout);
    return 0;
}

static NSDictionary* readRequest() {
    char text[8193] = {};
    size_t size = fread(text,1,sizeof(text),stdin);
    if (!size || size > 8192) return nil;
    id object = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:text length:size] options:0 error:nil];
    return [object isKindOfClass:NSDictionary.class] ? object : nil;
}

static bool integer(NSNumber* value, long long lo, long long hi) {
    return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() &&
        value.doubleValue == value.longLongValue && value.longLongValue >= lo && value.longLongValue <= hi;
}
static bool number(NSNumber* value) {
    return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && std::isfinite(value.doubleValue);
}
static bool flag(id value) { return value && CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID(); }
static bool text(id value) { return [value isKindOfClass:NSString.class] && [value length] > 0 && [value length] <= 200; }

static bool validSpec(NSDictionary* request) {
    NSDictionary* p=request[@"profile"];
    if (![p isKindOfClass:NSDictionary.class]) return false;
    NSDictionary* g=p[@"graphxDSK"], *r=p[@"replayDSK"];
    if (![g isKindOfClass:NSDictionary.class] || ![r isKindOfClass:NSDictionary.class]) return false;
    in_addr address;
    if (!text(p[@"address"]) || inet_pton(AF_INET,[p[@"address"] UTF8String],&address)!=1 ||
        !text(p[@"model"]) || !text(p[@"uniqueId"]) || !integer(p[@"me"],1,4) ||
        !integer(request[@"expectedProgram"],1,INT32_MAX) || !integer(request[@"expectedPreview"],1,INT32_MAX) ||
        [request[@"expectedProgram"] isEqual:request[@"expectedPreview"]] ||
        !integer(request[@"expiresAtMs"],1,9007199254740991LL)) return false;
    for (NSDictionary* key in @[g,r]) {
        if (!integer(key[@"number"],1,16) || !integer(key[@"fill"],1,INT32_MAX) || !integer(key[@"key"],1,INT32_MAX)) return false;
    }
    return ![g[@"number"] isEqual:r[@"number"]] && flag(g[@"preMultiplied"]) && flag(g[@"inverse"]) &&
        number(g[@"clip"]) && number(g[@"gain"]);
}

// Validate on the live SDK objects immediately before the single write.
static NSString* guard(NSDictionary* request, NSDictionary* observed) {
    NSDictionary* p=request[@"profile"];
    if (![observed[@"model"] isEqual:p[@"model"]] || ![observed[@"uniqueId"] isEqual:p[@"uniqueId"]] ||
        ![observed[@"address"] isEqual:p[@"address"]]) return @"Identité ou adresse du mélangeur différente du patch.";
    if (![observed[@"program"] isEqual:request[@"expectedProgram"]] || ![observed[@"preview"] isEqual:request[@"expectedPreview"]])
        return @"Le Program ou le Preview a changé.";
    for (NSString* key in @[@"transitioning",@"fadeToBlack",@"previewTransition"]) {
        if (!flag(observed[key]) || [observed[key] boolValue]) return @"Transition, FTB ou prévisualisation de transition engagée.";
    }
    if (!flag(observed[@"backgroundOnly"]) || ![observed[@"backgroundOnly"] boolValue]) return @"La prochaine transition doit porter sur BKGD seule.";
    NSArray* dsks=observed[@"dsks"];
    if (![dsks isKindOfClass:NSArray.class]) return @"Inventaire DSK incomplet.";
    for (id key in dsks) {
        if (![key isKindOfClass:NSDictionary.class] || !flag(key[@"tie"]) || !flag(key[@"moving"]) ||
            [key[@"tie"] boolValue] || [key[@"moving"] boolValue]) return @"Un DSK est lié ou en transition.";
    }
    for (NSString* role in @[@"graphxDSK",@"replayDSK"]) {
        NSDictionary* expected=p[role];
        NSUInteger n=[expected[@"number"] unsignedIntegerValue];
        if (n>dsks.count) return @"DSK du patch absent.";
        NSDictionary* actual=dsks[n-1];
        for (NSString* field in @[@"fill",@"key"]) if (![actual[field] isEqual:expected[field]]) return @"Sources Fill/Key différentes du patch.";
        if ([role isEqual:@"replayDSK"]) continue;
        if (!flag(actual[@"onAir"]) || ![actual[@"onAir"] boolValue] || !flag(actual[@"masked"]) || [actual[@"masked"] boolValue])
            return @"DSK GraphX retiré ou masqué.";
        for (NSString* field in @[@"preMultiplied",@"inverse"]) if (!flag(actual[field]) || ![actual[field] isEqual:expected[field]]) return @"Polarité ou prémultiplication DSK modifiée.";
        for (NSString* field in @[@"clip",@"gain"]) if (!number(actual[field]) || std::abs([actual[field] doubleValue]-[expected[field] doubleValue])>0.00001)
            return @"Niveaux du DSK modifiés.";
    }
    const double remaining=[request[@"expiresAtMs"] doubleValue]-NSDate.date.timeIntervalSince1970*1000;
    if (remaining<=0 || remaining>5000) return @"Fenêtre du CUT expirée ou hors limite.";
    return nil;
}

static NSArray* readDSKs(IBMDSwitcher* mixer) {
    Ref<IBMDSwitcherDownstreamKeyIterator> iter;
    if (mixer->CreateIterator(IID_IBMDSwitcherDownstreamKeyIterator,iter.out()) != S_OK) return nil;
    NSMutableArray* all=[NSMutableArray array];
    for (;;) {
        Ref<IBMDSwitcherDownstreamKey> k;
        HRESULT result=iter->Next(&k.p);
        if (result==S_FALSE) break;
        if (result!=S_OK || !k.p || all.count>=16) return nil;
        bool tie,moving,onAir,masked,pre,inverse;
        double clip,gain;
        BMDSwitcherInputId fill,key;
        if (k->GetTie(&tie)!=S_OK || k->IsTransitioning(&moving)!=S_OK || k->GetOnAir(&onAir)!=S_OK ||
            k->GetMasked(&masked)!=S_OK || k->GetPreMultiplied(&pre)!=S_OK || k->GetInverse(&inverse)!=S_OK ||
            k->GetClip(&clip)!=S_OK || k->GetGain(&gain)!=S_OK || k->GetInputFill(&fill)!=S_OK || k->GetInputCut(&key)!=S_OK)
            return nil;
        [all addObject:@{@"tie":@(tie),@"moving":@(moving),@"onAir":@(onAir),@"masked":@(masked),@"preMultiplied":@(pre),
            @"inverse":@(inverse),@"clip":@(clip),@"gain":@(gain),@"fill":@(fill),@"key":@(key)}];
    }
    return all;
}

// The wrapper has already durably reserved the transaction; consume the native send right once.
static bool reserveDispatch(NSDictionary* request) {
    NSString* dir=request[@"dispatchDirectory"], *tx=request[@"transactionId"], *digest=request[@"fingerprint"];
    if (![dir isKindOfClass:NSString.class] || !dir.isAbsolutePath || !text(tx) || tx.length>80 ||
        [tx rangeOfString:@"^[A-Za-z0-9_-]+$" options:NSRegularExpressionSearch].location!=0 ||
        !text(digest) || digest.length!=64) return false;
    NSString* receiptName=[tx stringByAppendingPathExtension:@"json"];
    auto read=[&](NSString* name) -> NSDictionary* {
        NSData* bytes=[NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:name]];
        if (!bytes || bytes.length>8192) return nil;
        id json=[NSJSONSerialization JSONObjectWithData:bytes options:0 error:nil];
        return [json isKindOfClass:NSDictionary.class] ? json : nil;
    };
    NSDictionary* lock=read(@"pending.json"), *reserved=read(receiptName);
    if (![lock[@"transactionId"] isEqual:tx] || ![lock[@"fingerprint"] isEqual:digest] ||
        ![reserved[@"fingerprint"] isEqual:digest] || ![reserved[@"result"][@"state"] isEqual:@"unknown"]) return false;
    const int root=open(dir.fileSystemRepresentation,O_RDONLY|O_DIRECTORY|O_NOFOLLOW);
    if (root<0) return false;
    NSString* name=[tx stringByAppendingPathExtension:@"sent"];
    const int marker=openat(root,name.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);
    if (marker<0) {close(root);return false;}
    const bool saved=write(marker,digest.UTF8String,64)==64 && fsync(marker)==0 && fsync(root)==0;
    close(marker);close(root);
    return saved;
}

static int perform(NSDictionary* request) {
    NSDictionary* profile=request[@"profile"];
    Ref<IBMDSwitcherDiscovery> discovery;
    discovery.p=CreateBMDSwitcherDiscoveryInstance();
    if (!discovery.p) return reply(@"rejected",@"Runtime SDK indisponible.");
    Ref<IBMDSwitcher> mixer;
    BMDSwitcherConnectToFailure reason;
    if(discovery->ConnectTo((__bridge CFStringRef)profile[@"address"],&mixer.p,&reason)!=S_OK) return reply(@"rejected",@"Connexion impossible.");
    Ref<IBMDSwitcherIdentityInformation> identity;
    if(mixer->QueryInterface(IID_IBMDSwitcherIdentityInformation,identity.out())!=S_OK) return reply(@"rejected",@"Identité matérielle illisible.");
    CFStringRef product=nullptr,unique=nullptr,ip=nullptr;
    if(mixer->GetProductName(&product)!=S_OK || !product) return reply(@"rejected",@"Modèle illisible.");
    NSString* model=CFBridgingRelease(product);
    if(identity->GetUniqueId(&unique)!=S_OK || !unique) return reply(@"rejected",@"Identifiant matériel illisible.");
    NSString* uid=CFBridgingRelease(unique);
    if(identity->GetIpAddress(&ip)!=S_OK || !ip) return reply(@"rejected",@"Adresse effective illisible.");
    NSString* address=CFBridgingRelease(ip);
    Ref<IBMDSwitcherMixEffectBlockIterator> blocks;
    if(mixer->CreateIterator(IID_IBMDSwitcherMixEffectBlockIterator,blocks.out())!=S_OK) return reply(@"rejected",@"Inventaire M/E indisponible.");
    for (int i=1;i<[profile[@"me"] intValue];i++) {
        Ref<IBMDSwitcherMixEffectBlock> skip;
        if(blocks->Next(&skip.p)!=S_OK || !skip.p) return reply(@"rejected",@"M/E absent.");
    }
    Ref<IBMDSwitcherMixEffectBlock> me;
    Ref<IBMDSwitcherTransitionParameters> tx;
    if(blocks->Next(&me.p)!=S_OK || !me.p || me->QueryInterface(IID_IBMDSwitcherTransitionParameters,tx.out())!=S_OK)
        return reply(@"rejected",@"Bloc de transition absent.");
    if (!reserveDispatch(request)) return reply(@"unknown",@"Réservation durable de transaction absente ou déjà consommée.");
    NSArray* dsks=readDSKs(mixer.p);
    BMDSwitcherInputId pgm,pvw;
    BMDSwitcherTransitionSelection next;
    bool moving,black,fading,previewTransition;
    if (!dsks || me->GetInTransition(&moving)!=S_OK || me->GetFadeToBlackFullyBlack(&black)!=S_OK ||
        me->GetFadeToBlackInTransition(&fading)!=S_OK || me->GetPreviewTransition(&previewTransition)!=S_OK ||
        tx->GetNextTransitionSelection(&next)!=S_OK || me->GetProgramInput(&pgm)!=S_OK || me->GetPreviewInput(&pvw)!=S_OK)
        return reply(@"rejected",@"Observation SDK incomplète.");
    NSDictionary* seen=@{@"model":model,@"uniqueId":uid,@"address":address,@"dsks":dsks,@"program":@(pgm),@"preview":@(pvw),
        @"transitioning":@(moving),@"fadeToBlack":@(black||fading),@"previewTransition":@(previewTransition),
        @"backgroundOnly":@(next==bmdSwitcherTransitionSelectionBackground)};
    NSString* refusal=guard(request,seen);
    if (refusal) return reply(@"rejected",refusal);
    if (me->PerformCut()!=S_OK) return reply(@"unknown",@"Réponse SDK ambiguë après émission.");
    auto limit=std::chrono::steady_clock::now()+std::chrono::milliseconds(1250);
    do {
        BMDSwitcherInputId current, preview;
        if (me->GetProgramInput(&current)!=S_OK || me->GetPreviewInput(&preview)!=S_OK) break;
        if (current==pvw) {
            NSArray* after=readDSKs(mixer.p);
            if (preview!=pgm || ![after isEqual:dsks]) return reply(@"unknown",@"Bus ou DSK repris après le CUT.");
            return reply(@"confirmed",@"Commutation observée dans le SDK.",@{@"program":@(current),@"preview":@(preview)});
        }
        if (current!=pgm) break;
        std::this_thread::sleep_for(std::chrono::milliseconds(20));
    } while (std::chrono::steady_clock::now()<limit);
    return reply(@"unknown",@"Programme attendu non confirmé dans le délai.");
}

int main(int argc,char** argv) {
    @autoreleasepool {
        if (argc!=2) return 2;
        if (!strcmp(argv[1],"--check-sdk")) {
            Ref<IBMDSwitcherDiscovery> discovery;
            discovery.p=CreateBMDSwitcherDiscoveryInstance();
            return discovery.p ? reply(@"available",@"Runtime SDK chargé sans connexion.") : reply(@"rejected",@"Runtime SDK indisponible.");
        }
        const bool offline=!strcmp(argv[1],"--check-guards");
        if (!offline && strcmp(argv[1],"--bench-cut")) return 2;
        NSDictionary* request=readRequest();
        if (!validSpec(request)) return reply(@"rejected",@"Profil de répétition incomplet.");
        if (offline) {
            if (![request[@"observed"] isKindOfClass:NSDictionary.class]) return reply(@"rejected",@"Observation de test absente.");
            NSString* why=guard(request,request[@"observed"]);
            return why ? reply(@"rejected",why) : reply(@"eligible",@"Contrôles logiciels satisfaits.");
        }
        return perform(request);
    }
}
