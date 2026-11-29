# เพิ่ม Guardian ตัวใหม่เข้า Framework

Framework แยก "ระบบกลาง" ออกจาก "ตัว guardian" ชัดเจน guardian หนึ่งตัวคือโมดูลหนึ่งชุดที่ประกอบด้วย 3 ส่วน
และลงทะเบียนด้วยบรรทัดเดียวใน `src/main.ts` ไม่ต้องแก้โค้ดของ Framework เลย

| ส่วน | อยู่ที่ไหน | หน้าที่ |
|---|---|---|
| Entity (Behavior Pack) | `packs/BP/entities/<ชื่อ>.json` | ตัวตนในโลก + property ที่ sync ไป client |
| รูปลักษณ์ (Resource Pack) | โมเดล, texture, แอนิเมชัน, animation controller, เสียง, อนุภาค | สิ่งที่ผู้เล่นเห็นและได้ยิน |
| นิยาม (Script) | `src/guardians/<ชื่อ>/index.ts` | ชื่อ, สกิล, คูลดาวน์, พฤติกรรม |

> ใช้ดีไซน์และแอสเซ็ตที่เป็นของคุณเองหรือสร้างขึ้นใหม่เท่านั้น (โมเดล, texture, เสียง, ชื่อ)
> Framework ไม่ผูกกับธีมใด จะเป็นอัศวิน สัตว์ประหลาด หรือหุ่นยนต์ก็ได้

---

## 1. Entity ใน Behavior Pack

คัดลอก `packs/BP/entities/midnight_sentinel.json` แล้วเปลี่ยน `identifier` สิ่งที่ **ต้องคงไว้**:

```jsonc
"properties": {
  "astral:pose":      { "type": "int",  "range": [0, 31], "default": 1, "client_sync": true }, // ท่าทางปัจจุบัน
  "astral:moving":    { "type": "bool", "default": false, "client_sync": true },               // เจ้าของกำลังเดิน
  "astral:aim":       { "type": "int",  "range": [-60, 60], "default": 0, "client_sync": true },// มุมก้ม/เงยตามสายตาเจ้าของ
  "astral:ts_active": { "type": "bool", "default": false, "client_sync": true }                // (ถ้าใช้) สถานะหยุดเวลา
},
"minecraft:type_family": { "family": ["astral_guardian", "inanimate"] },   // Framework ใช้ family นี้แยก guardian
"minecraft:physics":     { "has_gravity": false, "has_collision": false }, // ลอยและทะลุบล็อกได้
"minecraft:damage_sensor": { "triggers": [{ "cause": "all", "deals_damage": "no" }] },
"minecraft:collision_box": { "width": 0.05, "height": 0.05 },              // ไม่บังการคลิก/การตีของผู้เล่น
"minecraft:transient": {}                                                   // ไม่ถูกเซฟลงโลก
```

`default` ของ `astral:pose` ต้องเท่ากับค่า pose "summon" ของ guardian ตัวนั้น เพราะ entity ที่เพิ่งเกิดจะเล่นท่าเรียกทันที

## 2. Resource Pack

สิ่งที่ Framework คาดหวังจากฝั่ง client มีอย่างเดียว: **animation controller ที่เปลี่ยน state ตามค่า `q.property('astral:pose')`**
สคริปต์จะตั้งค่าเลขนี้เท่านั้น ไม่ได้สั่งเล่นแอนิเมชันโดยตรง ผู้เล่นทุกคน (รวมคนที่เดินเข้ามาทีหลัง) จึงเห็นท่าเดียวกันเสมอ

* ค่า pose 3 ค่าที่ Framework ตั้งเอง: `idle`, `summon`, `desummon` (เลขอะไรก็ได้ ระบุในนิยาม)
* ค่าอื่น ๆ เป็นของ guardian ตัวนั้นเอง (ท่าโจมตี ท่าสกิล)
* ถ้าสกิลเดียวกันถูกใช้ซ้ำติดกันได้ ให้มี pose 2 ค่าสลับกัน (เหมือน `AttackR` / `AttackL`) เพื่อให้ controller เปลี่ยน state ทุกครั้ง
* ชิ้นส่วนเอฟเฟกต์ที่อยากให้เห็นเฉพาะบางท่า ใช้ `part_visibility` ใน render controller ตามค่า pose

ทำได้ 2 ทาง:

**ก. ใช้ชุดเครื่องมือในโปรเจกต์ (แบบเดียวกับ Midnight Sentinel)**
`tools/sentinel_model.py` (โมเดล + texture แบบ procedural) และ `tools/sentinel_anims.py` (แอนิเมชัน + controller)
คัดลอกเป็นไฟล์ใหม่ แล้วเพิ่มขั้นตอนใน `tools/build.py` ข้อดีคือ `python3 tools/preview.py` เรนเดอร์ทุกเฟรมให้ดูได้โดยไม่ต้องเปิดเกม

**ข. ทำใน Blockbench** แล้ววางไฟล์ลงใน `packs/RP/` ตรง ๆ (`models/entity/`, `textures/entity/`, `animations/`,
`animation_controllers/`, `render_controllers/`, `entity/`) ไฟล์ใน `packs/` ถูกคัดลอกเข้าแพ็กตามเดิมทุกครั้งที่ build

เสียง: เพิ่ม event ใน `sounds/sound_definitions.json` (ถ้าใช้ `tools/sounds.py` ให้เพิ่มใน `SOUND_EVENTS`)
อนุภาค: เพิ่มใน `tools/particles.py` หรือวางไฟล์ `.particle.json` เอง

## 3. นิยามใน Script

```ts
// src/guardians/ember_wolf/index.ts
import { GuardianDefinition, AbilityDefinition, dealDamage, targetsInCone, fx } from "../../framework/index.js";

const Pose = { Idle: 0, Summon: 1, Desummon: 2, Bite: 3 } as const;

const bite: AbilityDefinition = {
    id: "bite",
    name: "Cinder Bite",
    cooldown: 60,                                   // tick (20 = 1 วินาที)
    activate({ session: s, player, guardian }) {
        const a = s.begin("bite", 10);              // เริ่ม action ยาว 10 tick (ยกเลิก action เดิมให้เอง)
        s.setPose(Pose.Bite);                       // สั่งท่าทางฝั่ง client
        s.setAnchor({ kind: "front", distance: 1.4, aim: true });   // ย้ายไปอยู่หน้าเจ้าของ
        a.at(4, () => {                             // tick ที่ 4 นับจากเริ่ม = จังหวะกระทบในแอนิเมชัน
            const dir = player.getViewDirection();
            for (const t of targetsInCone(player, player.getHeadLocation(), dir, 4, 0.8)) {
                dealDamage(player, t, 8, { pierce: true, knockback: { dir, h: 0.8, v: 0.3 } });
                fx.particle(guardian.dimension, "mypack:embers", fx.bodyCenter(t));
            }
        });
        a.onEnd(() => s.resetStance());             // กลับไปลอยหลังเจ้าของ (ทำงานเสมอ แม้ถูกยกเลิกกลางคัน)
        return true;                                // false = ไม่ได้ใช้จริง ไม่คิดคูลดาวน์
    },
};

export const EmberWolf: GuardianDefinition = {
    id: "mypack:ember_wolf",
    number: 3,
    name: "EMBER WOLF",
    entityType: "mypack:ember_wolf",
    poses: { idle: Pose.Idle, summon: Pose.Summon, desummon: Pose.Desummon },
    summonTicks: 16,
    desummonTicks: 10,
    follow: { back: 1.0, side: -0.7, up: 0.2 },
    sounds: { summon: "mypack.summon", desummon: "mypack.desummon", switch: "astral.switch", deny: "astral.deny" },
    abilities: [bite],
};
```

แล้วลงทะเบียนใน `src/main.ts`:

```ts
import { EmberWolf } from "./guardians/ember_wolf/index.js";
framework.register(EmberWolf);   // No.003
```

> import แบบ relative ต้องลงท้ายด้วย `.js` เสมอ (ข้อกำหนดของ Bedrock) `npm run validate` จะฟ้องถ้าลืม

### เครื่องมือที่ Framework เตรียมให้

| สิ่งที่ต้องการ | ใช้ |
|---|---|
| ลำดับเหตุการณ์ตาม tick | `s.begin(name, length)` → `a.at(t, fn)`, `a.every(first, last, step, fn)`, `a.onTick(fn)`, `a.onEnd(fn)` |
| ตำแหน่งของ guardian | `s.setAnchor({kind:"follow"})`, `{kind:"front", distance, side, up, aim}`, `{kind:"entity", target, distance}`, `{kind:"point", location, yaw}` |
| ท่าทาง / property | `s.setPose(n)`, `s.setProp(name, value)` |
| หาเป้าหมาย | `aimTarget(player, range)`, `targetsInCone(...)`, `targetsOnLine(...)`, `isValidTarget(...)` (กฎ PvP, สัตว์เลี้ยง, ชาวบ้าน รวมอยู่แล้ว) |
| ทำดาเมจ | `dealDamage(player, target, amount, { pierce, pin, knockback })` (นับคิลให้เจ้าของ และรองรับดาเมจสะสมช่วงหยุดเวลา) |
| เอฟเฟกต์ | `fx.particle`, `fx.sound`, `fx.soundTo`, `fx.line`, `fx.stopSoundNear` (ไม่ throw แม้ chunk ยังไม่โหลด) |
| ป้องกัน/สวนกลับ | `s.guard = { until, onHit(attacker, damage, projectile) }` |
| หยุดเวลา | `freeze.start(player, options, now)`, `freeze.end(...)`, `freeze.remaining(...)` — `options.effects` กำหนดเสียง อนุภาค หมอก สีแฟลช และเสียงประกาศตอนจบ (`endVoice`) ของแต่ละ guardian ได้เอง |
| หาเป้าหมายเป็นวง | `targetsInRadius(player, center, radius)` |
| ของตกแต่งมีอายุ | `spawnProp(dimension, type, location, lifetimeTicks, yaw)` — entity ที่หายเองเมื่อหมดเวลา (เช่นเสาที่ตกลงมา) การเคลื่อนไหวทำด้วยแอนิเมชันฝั่ง client |
| กระสุน/ของขว้าง | `launchShot(player, type, location, velocityPerTick, { lifetime, radius, onHit, onBlock, pierce, ignoreBlocks, onExpire })` — บินความเร็วคงที่ ตรวจชนเป้าและบล็อกทุก tick ค้างกลางอากาศเมื่อเวลาถูกหยุด และหยุดรออยู่หน้าเป้าที่ถูกหยุดเวลา (`pierce` = ทะลุเป้าแล้วบินต่อ, `ignoreBlocks` = ทะลุบล็อก, `onExpire` = ถึงปลายทาง) |
| บล็อกที่ถูกทำลาย | `ledger.start()` (เรียกครั้งเดียวตอนโหลดโมดูล), `ledger.nearby(dim, at, radius, max)`, `ledger.preview(rec, payer)`, `ledger.restore(rec, payer)`, หรือ `ledger.claim(rec, payer)` → `ledger.place(rec)` เมื่อเศษยังบินอยู่ — ทุกทางหักของที่บล็อกดรอปคืนเสมอ จึงสร้างไอเทมเพิ่มไม่ได้ |
| ผู้ช่วยที่สคริปต์บังคับเอง | `launchDrone(player, type, location, { lifetime, onTick(drone, age) → ตำแหน่งถัดไป / undefined / null, onExpire })` และ `removeProp(entity)` |
| สกิลแบบกดสองจังหวะ | `activate` คืน `false` ในจังหวะแรก (ไม่คิดคูลดาวน์) แล้วคืน `true` ในจังหวะที่สอง; `ctx.held` บอกว่าการกดนี้มาจากการกดค้าง |
| guardian ไม่ว่าง | `s.sealed = "ข้อความ"` — ระหว่างนี้สกิลและการโจมตีตามถูกปฏิเสธพร้อมแสดงข้อความ (ล้างด้วย `undefined`) |
| ดักดาเมจก่อนเกิด | `framework.onHurtBefore(ev => boolean)` — ทำงานใน before-event (อ่านอย่างเดียว ต้อง `system.run` ก่อนแก้ไขโลก) |
| ย้อนสถานะ | `rewind.record(player, radius, now)` วินาทีละครั้ง แล้ว `rewind.apply(player, span, radius, always)`; บล็อกใช้ `ledger.undoSince(...)` ให้เอง |
| ยืมบล็อกออกจากโลก | `startLoans()` (ครั้งเดียวตอนโหลดโมดูล), `borrowBlock(block)` → `Loan`, `returnBlock(loan)` — คืนเป็นบล็อกเดิมหรือเป็นไอเทมของมันเองครั้งเดียวเสมอ และจดลงข้อมูลโลกข้ามการรีสตาร์ต |
| ระยะ raycast | **เกมอ่าน `maxDistance` ของ raycast เป็นจำนวนเต็ม (ปัดเศษทิ้ง)** ให้ใช้ `vec.rayReach(ระยะ)` แล้วตรวจระยะจริงจากผลที่ได้เอง |
| สิ่งก่อสร้างชั่วคราว | `ledger.newCage(onDissolve)` → `ledger.buildCage(dim, cells, lifetimeTicks, cage)` — วางบล็อก `astral:mended_stone` (ไม่ดรอป หายเอง) เฉพาะในช่องอากาศ/ของเหลว แล้วคืนของเดิมเมื่อหมดเวลา |
| ข้อความสั้นบน Action Bar | `s.notify(text, now)` และ `hudStatus(session, now)` ในนิยาม |
| เก็บสถานะเฉพาะตัว | `s.data` (Map) |
| hook | `onSummon`, `onDismiss`, `onTick`, `basicAttack.onAttack` |

`basicAttack` (ไม่บังคับ) คือการโจมตีตามเมื่อเจ้าของโจมตีปกติ ดูตัวอย่างใน `src/guardians/midnight_sentinel/index.ts`

**Entity ประกอบสกิล** (ที่ใช้กับ `spawnProp` / `launchShot`) ต้องมี family `astral_prop` และ `inanimate`
(กระสุนเพิ่ม `astral_projectile` เพื่อให้บริการหยุดเวลาปฏิบัติเหมือนลูกธนู), ไม่มี `minecraft:health`, ไม่มีแรงโน้มถ่วง, `damage_sensor` ปิดทุกดาเมจ
และ `minecraft:transient` ดูตัวอย่างที่ `packs/BP/entities/sun_shard.json` และ `obelisk.json`
ตัวที่ไม่ได้ถูกติดตามโดย Framework (เช่นค้างจากเซิร์ฟเวอร์ล่ม) จะถูกเก็บกวาดอัตโนมัติ

ตัวอย่างครบทั้งสองแบบอยู่ใน `src/guardians/noon_sovereign/index.ts` (No.002) ซึ่งใช้ชื่อ bone ชุดเดียวกับ No.001
จึงนำตัวสร้างแอนิเมชันร่วม (ambient, summon, attack, barrage ฯลฯ) มาใช้ซ้ำได้ — ดู `tools/sovereign_anims.py`

## 4. ให้ผู้เล่นใช้ guardian ตัวใหม่

* ค่าเริ่มต้นของทุกคน: `CONFIG.defaultGuardian` ใน `src/config.ts`
* ผู้เล่นเลือกเอง: **แต่ละ guardian มีไอเทมควบคุมของตัวเอง** กำหนดใน `CONFIG.controllerItems` (guardian id → item id) หรือ `controllerItem` ในนิยาม
  เพิ่มไอเทมใหม่ที่ `packs/BP/items/` + สูตรคราฟต์ + ไอคอน (`tools/icons.py` → `VARIANTS`) + ชื่อใน lang แล้ว `npm run validate` จะตรวจว่าครบ
  ถือไอเทมไหนก็คือเลือกตัวนั้น คูลดาวน์เก็บแยกตามผู้เล่นและ guardian
* เปลี่ยนรายคน (ผู้ดูแล): `/scriptevent astral:bind mypack:ember_wolf` — ค่าที่เลือกถูกเก็บติดตัวผู้เล่น
* ดูรายการทั้งหมด: `/scriptevent astral:list`
* จากสคริปต์ของคุณเอง: `framework.bind(player, "mypack:ember_wolf")` (ทำระบบปลดล็อก, ไอเทมเลือก guardian ฯลฯ ได้ตามต้องการ)

Framework ไม่มีไอเทมกลางอีกแล้ว: guardian ที่ไม่มีไอเทมของตัวเองจะใช้ `CONFIG.controllerItem` ร่วมกัน

## 5. Build และทดสอบ

```bash
cd astral-guardians
npm install
npm test        # typecheck → build → validate → smoke test
```

* `tools/validate.py` ตรวจว่าทุกการอ้างอิงมีอยู่จริง (bone, locator, particle, sound, property, pose, import)
  ถ้าเพิ่ม guardian ด้วยเครื่องมือ Python ให้เพิ่มบรรทัด `check_guardian(...)` / `check_entity(...)` ของตัวใหม่ในไฟล์นี้ด้วย
* `tools/smoke/smoke.mjs` รันสคริปต์ที่ compile แล้วบน mock ของ Script API ที่เข้มงวด เพิ่มฉากทดสอบของสกิลใหม่ได้ที่นี่
* ผลลัพธ์อยู่ที่ `dist/AstralGuardians.mcaddon`
