// Static game data: monsters, adventurers, traps, rooms, research and core levels.
import type {
  AdvClass, AdvClassDef, CoreLevelDef, HeroDef, Race, Rarity, ResearchDef, RoomDef, RoomType,
  SpeciesDef, SpeciesId, TrapDef, TrapType,
} from './types';

export const W = 33;
export const H = 33;
export const CENTER = { x: 16, y: 16 };
export const ENTRANCE = { x: 16, y: 7 };
/** top-left of the 3x3 Dungeon Core room */
export const CORE_POS = { x: 15, y: 22 };

export const RARITY: Record<Rarity, { name: string; thai: string; color: string; mult: number; order: number }> = {
  common: { name: 'Common', thai: 'ธรรมดา', color: '#a7b0ba', mult: 1, order: 0 },
  uncommon: { name: 'Uncommon', thai: 'ไม่ธรรมดา', color: '#5fd17a', mult: 1.4, order: 1 },
  rare: { name: 'Rare', thai: 'หายาก', color: '#4b9bff', mult: 2, order: 2 },
  epic: { name: 'Epic', thai: 'มหากาพย์', color: '#b06cff', mult: 3, order: 3 },
  legendary: { name: 'Legendary', thai: 'ตำนาน', color: '#ffb340', mult: 4.5, order: 4 },
  mythic: { name: 'Mythic', thai: 'เทพนิยาย', color: '#ff4f6e', mult: 6, order: 5 },
};
export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

export const RACE: Record<Race, { name: string; thai: string; color: string; desc: string }> = {
  undead: { name: 'Undead', thai: 'อันเดด', color: '#8fe3c4', desc: 'ฟื้นคืนชีพ ดูดพลังชีวิต ต่อสู้ยืดเยื้อ' },
  demon: { name: 'Demon', thai: 'ปีศาจ', color: '#ff6a3d', desc: 'ความเสียหายสูง เผาไหม้ และคำสาป' },
  construct: { name: 'Construct', thai: 'สิ่งปลุกเสก', color: '#b8b2a6', desc: 'ป้องกันสูง ต้านทานสถานะ ควบคุมพื้นที่' },
  slime: { name: 'Slime', thai: 'สไลม์', color: '#7be04a', desc: 'แบ่งตัว กัดกร่อนเกราะ ดูดซับความเสียหาย' },
  beast: { name: 'Magical Beast', thai: 'สัตว์เวท', color: '#e0b25a', desc: 'ความเร็ว ซุ่มโจมตี ความเสียหายฉับพลัน' },
  dragon: { name: 'Dragon', thai: 'มังกร', color: '#ff9442', desc: 'ทำลายล้าง โจมตีวงกว้าง คุมสนามรบ' },
};

const S = (hp: number, mana: number, patk: number, matk: number, pdef: number, mres: number,
  aspd: number, move: number, range: number, crit: number) =>
  ({ hp, mana, patk, matk, pdef, mres, aspd, move, range, crit });

export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  skeleton: {
    id: 'skeleton', name: 'Skeleton', race: 'undead', rarity: 'common', role: 'melee', size: 1,
    base: S(170, 70, 17, 5, 14, 8, 1.0, 1.6, 0.9, 0.05),
    skill: { id: 'bonespear', name: 'Bone Spear', desc: 'ขว้างหอกกระดูก สร้างความเสียหายกายภาพ 200% และทำให้ช้าลง 30% เป็นเวลา 2 วินาที' },
    passive: { id: 'reassemble', name: 'Reassemble', desc: 'เมื่อตายครั้งแรกในแต่ละ Wave จะประกอบร่างใหม่หลัง 3 วินาทีด้วยพลังชีวิต 50%' },
    evoPerk: { id: 'undying', name: 'Undying Legion', desc: 'ฟื้นคืนชีพด้วยพลังชีวิต 100% และได้พลังโจมตี +30% หลังฟื้น' },
    evoNames: ['Skeleton Champion', 'Bone Lord'],
    tip: 'ราคาถูก ตายแล้วลุกได้ เหมาะเป็นกำแพงซื้อเวลาหน้ากับดัก',
    lore: 'กระดูกของนักผจญภัยผู้หลงทาง ถูกผูกด้วยเวทให้รับใช้จอมมารชั่วนิรันดร์',
  },
  deathknight: {
    id: 'deathknight', name: 'Death Knight', race: 'undead', rarity: 'epic', role: 'melee', size: 1.2,
    base: S(520, 80, 40, 20, 34, 26, 0.9, 1.6, 1.0, 0.1),
    skill: { id: 'deathgrip', name: 'Death Grip', desc: 'กระชากศัตรูแนวหลังที่อยู่ไกลที่สุดในระยะ 6 ช่องเข้ามาหาตัว สร้างความเสียหายเวท 120% และสตัน 1.2 วินาที' },
    passive: { id: 'unholyvigor', name: 'Unholy Vigor', desc: 'ดูดพลังชีวิต 20% ของความเสียหายที่สร้าง' },
    evoPerk: { id: 'lordofruin', name: 'Lord of Ruin', desc: 'Death Grip สาปเป้าหมาย 4 วินาที และให้โล่ 20% ของพลังชีวิตสูงสุด' },
    evoNames: ['Death Knight Commander', 'Lord of Ruin'],
    tip: 'ดึงนักบวชและนักเวทออกจากแนวหลังมาให้มอนสเตอร์ตัวอื่นรุม',
    lore: 'อัศวินผู้ขายวิญญาณแลกกับชีวิตอมตะ ดาบของเขายังกระหายเลือดผู้กล้า',
  },
  lich: {
    id: 'lich', name: 'Lich', race: 'undead', rarity: 'legendary', role: 'caster', size: 1.15, flying: true,
    base: S(380, 100, 10, 52, 18, 40, 0.7, 1.4, 3.8, 0.08),
    skill: { id: 'frostnova', name: 'Frost Nova', desc: 'ระเบิดน้ำแข็งรัศมี 1.6 ช่อง สร้างความเสียหายเวท 220% และแช่แข็ง 1.5 วินาที' },
    passive: { id: 'phylactery', name: 'Phylactery of Souls', desc: 'เมื่อนักผจญภัยตายในระยะ 4.5 ช่อง จะปลุกเป็น Skeleton Thrall รับใช้ (สูงสุด 3 ตัว)' },
    evoPerk: { id: 'archlich', name: 'Archlich', desc: 'Frost Nova รัศมี +50% และ Thrall สูงสุด 5 ตัว' },
    evoNames: ['Archlich', 'Lich King'],
    tip: 'ยิ่งศัตรูตายมาก กองทัพยิ่งใหญ่ วางไว้หลังแนวรับใกล้กับดัก',
    lore: 'จอมเวทผู้ซ่อนดวงวิญญาณไว้ในคริสตัล ความตายเป็นเพียงความไม่สะดวกเล็กน้อย',
  },
  imp: {
    id: 'imp', name: 'Imp', race: 'demon', rarity: 'common', role: 'caster', size: 0.7, flying: true,
    base: S(110, 60, 6, 19, 6, 14, 0.75, 1.7, 3.4, 0.05),
    skill: { id: 'fireball', name: 'Fireball', desc: 'ลูกไฟระเบิดรัศมี 1.2 ช่อง สร้างความเสียหายเวท 180% และติดไฟ' },
    passive: { id: 'kindling', name: 'Kindling', desc: 'การโจมตีปกติทำให้ศัตรูติดไฟ (Burn)' },
    evoPerk: { id: 'pyrefiend', name: 'Pyre Fiend', desc: 'Fireball แตกออกเป็นระเบิดย่อยอีก 2 ลูก' },
    evoNames: ['Pyre Fiend', 'Infernal Herald'],
    tip: 'ดาเมจไฟต่อเนื่องราคาถูก ใช้คู่กับ Poison Vent เพื่อเกิดคอมโบ Combustion',
    lore: 'ปีศาจตัวจิ๋วจอมซน หัวเราะคิกคักทุกครั้งที่เห็นอะไรลุกเป็นไฟ',
  },
  hellhound: {
    id: 'hellhound', name: 'Hellhound', race: 'demon', rarity: 'rare', role: 'assassin', size: 1,
    base: S(260, 70, 30, 22, 16, 16, 1.15, 2.4, 0.9, 0.12),
    skill: { id: 'pounce', name: 'Infernal Pounce', desc: 'กระโจนใส่ศัตรูที่เลือดน้อยที่สุดในระยะ 5 ช่อง ความเสียหาย 220% และติดไฟ 2 ชั้น' },
    passive: { id: 'hellfireaura', name: 'Hellfire Aura', desc: 'ศัตรูรอบตัว 1.5 ช่องถูกเผาไหม้ทุกวินาที' },
    evoPerk: { id: 'cerberus', name: 'Cerberus Spawn', desc: 'Pounce สร้างความเสียหายรอบจุดตก รัศมี 1.2 ช่อง' },
    evoNames: ['Cerberus Spawn', 'Hound of Ruin'],
    tip: 'ไล่ล่าศัตรูที่บาดเจ็บ ปิดจบเป้าหมายก่อนนักบวชจะรักษาทัน',
    lore: 'สุนัขล่าวิญญาณจากขุมนรก กลิ่นกำมะถันนำหน้ามันเสมอ',
  },
  archdemon: {
    id: 'archdemon', name: 'Archdemon', race: 'demon', rarity: 'legendary', role: 'melee', size: 1.6,
    base: S(760, 120, 50, 56, 36, 36, 0.85, 1.7, 1.2, 0.12),
    skill: { id: 'hellstorm', name: 'Hellstorm', desc: 'เรียกอุกกาบาตเพลิง 5 ลูกถล่มกลุ่มศัตรู ลูกละ 150% ความเสียหายเวทพร้อมติดไฟ' },
    passive: { id: 'malediction', name: 'Malediction', desc: 'การโจมตีสาปศัตรู ลดพลังโจมตีและป้องกัน 20% เป็นเวลา 4 วินาที' },
    evoPerk: { id: 'demonlord', name: 'Demon Lord', desc: 'ศัตรูที่ติดไฟได้รับความเสียหายจากทุกแหล่ง +25%' },
    evoNames: ['Demon Lord', 'Prince of the Abyss'],
    tip: 'ศูนย์กลางพลังทำลาย วางในห้องบอสหรือห้องประจำการกลางเส้นทาง',
    lore: 'ขุนพลแห่งนรกผู้ยอมคุกเข่าให้จอมมารเพียงผู้เดียว',
  },
  stonegolem: {
    id: 'stonegolem', name: 'Stone Golem', race: 'construct', rarity: 'uncommon', role: 'tank', size: 1.3,
    base: S(340, 80, 18, 0, 30, 16, 0.65, 1.1, 0.95, 0.03),
    skill: { id: 'groundslam', name: 'Ground Slam', desc: 'ทุบพื้นรัศมี 1.6 ช่อง สร้างความเสียหายกายภาพ 150% และสตัน 1.2 วินาที' },
    passive: { id: 'unyielding', name: 'Unyielding Stone', desc: 'ระยะเวลาสถานะควบคุมลดลงครึ่งหนึ่ง และรับความเสียหายกายภาพลดลง 15%' },
    evoPerk: { id: 'mountainheart', name: 'Mountain Heart', desc: 'Ground Slam ยั่วยุศัตรูที่โดน 2 วินาที' },
    evoNames: ['Granite Colossus', 'Mountain Heart'],
    tip: 'แท็งก์ราคาประหยัด ขวางทางเดินแคบให้ศัตรูติดอยู่ในระยะกับดัก',
    lore: 'หินจากผนังถ้ำที่ได้รับชีวิตจากพลังของคอร์',
  },
  gargoyle: {
    id: 'gargoyle', name: 'Gargoyle', race: 'construct', rarity: 'rare', role: 'assassin', size: 1.05, flying: true,
    base: S(280, 70, 28, 0, 26, 22, 0.95, 2.2, 0.9, 0.1),
    skill: { id: 'dive', name: 'Petrifying Dive', desc: 'โฉบลงใส่ศัตรูแนวหลังที่ไกลที่สุด ความเสียหาย 180% และใบ้ (Silence) 2.5 วินาที' },
    passive: { id: 'stoneform', name: 'Stone Form', desc: 'เมื่อพลังชีวิตต่ำกว่า 30% ครั้งแรก จะกลายเป็นหิน 2.5 วินาที ไม่รับความเสียหายและฟื้นพลังชีวิต 35%' },
    evoPerk: { id: 'sentinel', name: 'Grotesque Sentinel', desc: 'Dive สตันเพิ่ม 1 วินาที' },
    evoNames: ['Grotesque Sentinel', 'Obsidian Warden'],
    tip: 'ปิดเสียงนักเวทและนักบวช ตัดการรักษาของปาร์ตี้',
    lore: 'รูปปั้นเฝ้าประตูที่ลืมตาตื่นเมื่อมีผู้บุกรุก',
  },
  irongolem: {
    id: 'irongolem', name: 'Iron Golem', race: 'construct', rarity: 'epic', role: 'tank', size: 1.5,
    base: S(760, 90, 30, 0, 55, 30, 0.6, 1.1, 1.0, 0.03),
    skill: { id: 'tauntprotocol', name: 'Taunt Protocol', desc: 'ยั่วยุศัตรูรอบตัว 3 ช่องเป็นเวลา 3 วินาที และลดความเสียหายที่ได้รับ 40% เป็นเวลา 4 วินาที' },
    passive: { id: 'reflect', name: 'Reflective Plating', desc: 'สะท้อนความเสียหายกายภาพ 25% กลับไปยังผู้โจมตี' },
    evoPerk: { id: 'juggernaut', name: 'Juggernaut', desc: 'Taunt Protocol ดูดศัตรูในระยะ 4 ช่องเข้าหาตัว' },
    evoNames: ['Juggernaut', 'Titan Engine'],
    tip: 'ยืนกลางกับดักแล้วยั่วยุ ศัตรูจะรุมเหล็กกล้าขณะที่กับดักทำงาน',
    lore: 'เครื่องจักรสงครามที่หลอมจากชุดเกราะของอัศวินนับร้อย',
  },
  acidslime: {
    id: 'acidslime', name: 'Acid Slime', race: 'slime', rarity: 'common', role: 'melee', size: 0.8,
    base: S(200, 60, 13, 12, 10, 10, 0.85, 1.2, 0.9, 0.03),
    skill: { id: 'acidspit', name: 'Acid Spit', desc: 'พ่นกรดรัศมี 1 ช่อง ความเสียหายเวท 150% และกัดกร่อนเกราะ 2 ชั้น' },
    passive: { id: 'corrosive', name: 'Corrosive Body', desc: 'การโจมตีกัดกร่อนเกราะ ลดพลังป้องกันกายภาพ 15% ต่อชั้น (สูงสุด 4 ชั้น)' },
    evoPerk: { id: 'caustic', name: 'Caustic Ooze', desc: 'กัดกร่อนได้สูงสุด 6 ชั้น ชั้นละ 20%' },
    evoNames: ['Caustic Ooze', 'Corrosion Tyrant'],
    tip: 'ทำลายเกราะของ Knight และ Paladin ให้มอนสเตอร์สายกายภาพตีเข้า',
    lore: 'เมือกกรดที่ละลายได้แม้กระทั่งเหล็กกล้าของอัศวิน',
  },
  poisonslime: {
    id: 'poisonslime', name: 'Poison Slime', race: 'slime', rarity: 'uncommon', role: 'melee', size: 0.85,
    base: S(240, 80, 12, 20, 12, 18, 0.85, 1.2, 1.4, 0.03),
    skill: { id: 'toxiccloud', name: 'Toxic Cloud', desc: 'สร้างหมอกพิษรัศมี 1.6 ช่อง 5 วินาที ศัตรูในหมอกติดพิษสะสม' },
    passive: { id: 'noxious', name: 'Noxious Membrane', desc: 'ศัตรูที่โจมตีระยะประชิดใส่จะติดพิษ' },
    evoPerk: { id: 'plaguemother', name: 'Plague Mother', desc: 'เมื่อตายทิ้งหมอกพิษขนาดใหญ่ และหมอกพิษทำให้ช้าลง 25%' },
    evoNames: ['Plague Mother', 'Blight Queen'],
    tip: 'ควบคุมพื้นที่แคบ ศัตรูที่จับกลุ่มจะติดพิษพร้อมกัน',
    lore: 'สไลม์ที่เติบโตในบ่อน้ำเน่า พิษของมันกัดกินแม้คาถาศักดิ์สิทธิ์',
  },
  kingslime: {
    id: 'kingslime', name: 'King Slime', race: 'slime', rarity: 'mythic', role: 'tank', size: 1.7,
    base: S(1300, 100, 34, 34, 40, 40, 0.7, 1.1, 1.2, 0.05),
    skill: { id: 'royalsplit', name: 'Royal Split', desc: 'แบ่งตัวสร้าง Slimeling 2 ตัวช่วยรบ' },
    passive: { id: 'gelatinous', name: 'Gelatinous Mass', desc: 'ทุก 8 วินาทีได้รับโล่ 15% ของพลังชีวิตสูงสุด เมื่อตายแตกเป็น Royal Slime 2 ตัว' },
    evoPerk: { id: 'emperor', name: 'Slime Emperor', desc: 'โล่เพิ่มเป็น 2 เท่า และ Slimeling กัดกร่อนเกราะ' },
    evoNames: ['Slime Emperor', 'Primordial Ooze'],
    tip: 'กำแพงที่ไม่มีวันพัง ยิ่งโดนตียิ่งแบ่งตัว เหมาะเป็นบอส',
    lore: 'สไลม์ที่กลืนกินมงกุฎของกษัตริย์ผู้บุกรุก และกลืนกินกษัตริย์ไปด้วย',
  },
  direwolf: {
    id: 'direwolf', name: 'Dire Wolf', race: 'beast', rarity: 'common', role: 'melee', size: 0.95,
    base: S(150, 70, 18, 0, 9, 8, 1.25, 2.3, 0.85, 0.12),
    skill: { id: 'howl', name: 'Howl', desc: 'หอนปลุกใจ เพิ่มความเร็วโจมตี 35% และความเร็วเคลื่อนที่ 20% ให้พวกเดียวกันในระยะ 4 ช่อง 5 วินาที' },
    passive: { id: 'packhunter', name: 'Pack Hunter', desc: 'พลังโจมตี +10% ต่อสัตว์เวทพวกเดียวกันในระยะ 3 ช่อง (สูงสุด +30%)' },
    evoPerk: { id: 'alpha', name: 'Alpha', desc: 'Howl ทำให้ศัตรูรอบตัว 3 ช่องช้าลง 30%' },
    evoNames: ['Alpha Wolf', 'Moonfang'],
    tip: 'จัดเป็นฝูง 3 ตัวขึ้นไป พลังโจมตีจะเพิ่มขึ้นมาก',
    lore: 'หมาป่ายักษ์ที่ล่าเป็นฝูงในอุโมงค์มืด',
  },
  minotaur: {
    id: 'minotaur', name: 'Minotaur', race: 'beast', rarity: 'rare', role: 'melee', size: 1.35,
    base: S(420, 90, 34, 0, 24, 14, 0.8, 1.6, 1.0, 0.1),
    skill: { id: 'charge', name: 'Rampaging Charge', desc: 'พุ่งชนเป็นเส้นตรง 5 ช่อง ความเสียหาย 200% และสตันทุกคนที่โดน 1.2 วินาที' },
    passive: { id: 'bloodrage', name: 'Bloodrage', desc: 'พลังโจมตีเพิ่มขึ้นตามพลังชีวิตที่เสียไป (สูงสุด +70%)' },
    evoPerk: { id: 'labyrinthking', name: 'Labyrinth King', desc: 'พลังชีวิตสูงสุด +25% และการพุ่งชนกระแทกศัตรูกระเด็น' },
    evoNames: ['Labyrinth King', 'Bull of Ruin'],
    tip: 'วางในทางเดินตรงยาว พุ่งชนได้ทั้งแถว',
    lore: 'ผู้พิทักษ์เขาวงกตโบราณ ยิ่งบาดเจ็บยิ่งคลั่ง',
  },
  chimera: {
    id: 'chimera', name: 'Chimera', race: 'beast', rarity: 'epic', role: 'assassin', size: 1.25,
    base: S(420, 100, 42, 36, 22, 20, 1.05, 2.3, 1.0, 0.2),
    skill: { id: 'triplebreath', name: 'Triple Breath', desc: 'สามหัวพ่นลมหายใจรูปกรวย 3 ช่อง ทำให้ติดไฟ ติดพิษ และช้าลง พร้อมกัน' },
    passive: { id: 'ambush', name: 'Ambush Predator', desc: 'เริ่มต้นในสถานะล่องหน และการโจมตีแรกต่อเป้าหมายใหม่ติดคริติคอลเสมอ +50%' },
    evoPerk: { id: 'apex', name: 'Apex Chimera', desc: 'กลับเข้าสู่สถานะล่องหนหลังสังหารศัตรู' },
    evoNames: ['Apex Chimera', 'Elder Chimera'],
    tip: 'ซุ่มรอในห้องข้างทาง แล้วตะปบเป้าหมายแรกด้วยคริติคอล',
    lore: 'สิ่งมีชีวิตจากการทดลองต้องห้าม ราชสีห์ แพะ และอสรพิษในร่างเดียว',
  },
  wyvern: {
    id: 'wyvern', name: 'Wyvern', race: 'dragon', rarity: 'uncommon', role: 'ranged', size: 1.1, flying: true,
    base: S(190, 80, 22, 6, 12, 12, 0.9, 2.0, 3.0, 0.08),
    skill: { id: 'strafe', name: 'Strafing Run', desc: 'บินกวาดเป็นแนวยาว 4 ช่อง ความเสียหาย 170% ต่อทุกเป้าหมายในแนวพร้อมติดพิษ' },
    passive: { id: 'venomtail', name: 'Venom Tail', desc: 'การโจมตีปกติทำให้ติดพิษ' },
    evoPerk: { id: 'skyreaver', name: 'Skyreaver', desc: 'Strafing Run กัดกร่อนเกราะ และระยะโจมตี +1' },
    evoNames: ['Skyreaver', 'Storm Wyvern'],
    tip: 'มือปืนระยะไกลราคาย่อมเยา เหมาะกับทางเดินยาว',
    lore: 'ญาติห่าง ๆ ของมังกร หางมีเหล็กในอาบพิษ',
  },
  drake: {
    id: 'drake', name: 'Drake', race: 'dragon', rarity: 'rare', role: 'melee', size: 1.2,
    base: S(380, 80, 26, 32, 22, 26, 0.85, 1.6, 1.4, 0.06),
    skill: { id: 'flamebreath', name: 'Flame Breath', desc: 'พ่นไฟรูปกรวย 2.5 ช่อง ความเสียหายเวท 200% และติดไฟ 2 ชั้น' },
    passive: { id: 'dragonscale', name: 'Dragonscale', desc: 'รับความเสียหายเวทลดลง 25% และไม่ติดไฟ' },
    evoPerk: { id: 'elderdrake', name: 'Elder Drake', desc: 'Flame Breath ทิ้งพื้นลุกเป็นไฟ 3 วินาที' },
    evoNames: ['Elder Drake', 'Magma Drake'],
    tip: 'ใช้คู่กับ Gravity Rune ดึงศัตรูมารวมกันแล้วพ่นไฟ',
    lore: 'มังกรหนุ่มที่ยังบินไม่ได้ แต่ลมหายใจร้อนพอจะหลอมเหล็ก',
  },
  ancientdragon: {
    id: 'ancientdragon', name: 'Ancient Dragon', race: 'dragon', rarity: 'mythic', role: 'caster', size: 2,
    base: S(1100, 140, 60, 72, 46, 46, 0.75, 1.5, 2.4, 0.12),
    skill: { id: 'cataclysm', name: 'Cataclysm', desc: 'ถล่มพื้นที่รัศมี 2.6 ช่องด้วยเพลิงมังกร ความเสียหายเวท 300% สตัน 1.2 วินาที และพื้นลุกไหม้ 4 วินาที' },
    passive: { id: 'dragonfear', name: 'Dragon Fear', desc: 'ศัตรูในระยะ 4 ช่องความเร็วโจมตี -25% และความเสียหาย -15%' },
    evoPerk: { id: 'worldender', name: 'World Ender', desc: 'Cataclysm ถล่มซ้ำอีกครั้งด้วยพลังครึ่งหนึ่ง' },
    evoNames: ['World Ender', 'Dragon of the Last Night'],
    tip: 'อาวุธทำลายล้างขั้นสุดท้าย คุ้มค่ากับการเป็นบอส',
    lore: 'มังกรที่หลับใหลใต้ภูเขามานับพันปี ตื่นขึ้นเพราะเสียงเรียกของจอมมาร',
  },
};

export const SPECIES_LIST: SpeciesId[] = [
  'skeleton', 'deathknight', 'lich',
  'imp', 'hellhound', 'archdemon',
  'stonegolem', 'gargoyle', 'irongolem',
  'acidslime', 'poisonslime', 'kingslime',
  'direwolf', 'minotaur', 'chimera',
  'wyvern', 'drake', 'ancientdragon',
];

export const RACE_ORDER: Race[] = ['undead', 'demon', 'construct', 'slime', 'beast', 'dragon'];

// ---------- adventurers ----------

export const ADV: Record<AdvClass, AdvClassDef> = {
  knight: {
    id: 'knight', name: 'Knight', thai: 'อัศวิน', role: 'tank', firstWave: 2, cost: 3,
    base: S(230, 90, 14, 0, 26, 18, 0.8, 1.45, 0.95, 0.05),
    skill: { id: 'shieldwall', name: 'Shield Wall', desc: 'ยั่วยุมอนสเตอร์รอบตัวและลดความเสียหายให้ทีม 25%' },
    passive: { id: 'guardian', name: 'Guardian', desc: 'รับความเสียหายแทนเพื่อนร่วมทีมใกล้ตัว 20%' },
  },
  warrior: {
    id: 'warrior', name: 'Warrior', thai: 'นักรบ', role: 'melee', firstWave: 1, cost: 2,
    base: S(175, 80, 20, 0, 18, 12, 1.0, 1.55, 0.95, 0.1),
    skill: { id: 'whirlwind', name: 'Whirlwind', desc: 'หมุนฟันรอบตัว 180% ความเสียหายกายภาพ' },
    passive: { id: 'battlerage', name: 'Battle Rage', desc: 'พลังโจมตีเพิ่มขึ้นทุกครั้งที่ถูกโจมตี' },
  },
  assassin: {
    id: 'assassin', name: 'Assassin', thai: 'นักฆ่า', role: 'assassin', firstWave: 8, cost: 3,
    base: S(125, 70, 26, 0, 12, 12, 1.15, 2.0, 0.85, 0.3),
    skill: { id: 'shadowstep', name: 'Shadowstep', desc: 'วาร์ปไปด้านหลังมอนสเตอร์แนวหลังและแทงคริติคอล 250%' },
    passive: { id: 'vanish', name: 'Vanish', desc: 'ล่องหนจนกว่าจะโจมตีครั้งแรก และเล็งมอนสเตอร์แนวหลัง' },
  },
  archer: {
    id: 'archer', name: 'Archer', thai: 'นักธนู', role: 'ranged', firstWave: 1, cost: 2,
    base: S(110, 80, 18, 0, 10, 10, 0.85, 1.5, 4.0, 0.15),
    skill: { id: 'volley', name: 'Volley', desc: 'ยิงลูกธนู 5 ดอกใส่มอนสเตอร์ในระยะ' },
    passive: { id: 'kiting', name: 'Kiting', desc: 'ถอยห่างเมื่อมอนสเตอร์ระยะประชิดเข้าใกล้' },
  },
  mage: {
    id: 'mage', name: 'Mage', thai: 'นักเวท', role: 'caster', firstWave: 6, cost: 3,
    base: S(100, 100, 6, 24, 8, 22, 0.6, 1.4, 3.6, 0.05),
    skill: { id: 'meteor', name: 'Arcane Meteor', desc: 'อุกกาบาตเวทใส่กลุ่มมอนสเตอร์ 170% และติดไฟ' },
    passive: { id: 'frostbite', name: 'Frostbite', desc: 'การโจมตีปกติทำให้ช้าลง' },
  },
  priest: {
    id: 'priest', name: 'Priest', thai: 'นักบวช', role: 'support', firstWave: 4, cost: 3,
    base: S(110, 100, 6, 14, 10, 20, 0.5, 1.4, 3.6, 0.03),
    skill: { id: 'sanctuary', name: 'Sanctuary', desc: 'รักษาทีมรอบตัวและชำระล้างสถานะผิดปกติ' },
    passive: { id: 'purify', name: 'Purify', desc: 'รักษาเพื่อนที่บาดเจ็บ และชำระล้างสถานะทุก 6 วินาที' },
  },
  paladin: {
    id: 'paladin', name: 'Paladin', thai: 'พาลาดิน', role: 'tank', firstWave: 9, cost: 4,
    base: S(220, 100, 17, 15, 24, 24, 0.8, 1.45, 0.95, 0.06),
    skill: { id: 'consecrate', name: 'Consecrate', desc: 'พื้นศักดิ์สิทธิ์ทำร้ายมอนสเตอร์ (x2 ต่ออันเดด) และรักษาทีม' },
    passive: { id: 'holybane', name: 'Holy Bane', desc: 'ความเสียหาย +60% ต่ออันเดด +30% ต่อปีศาจ และหยุดการฟื้นคืนชีพ' },
  },
  rogue: {
    id: 'rogue', name: 'Rogue', thai: 'โจร', role: 'melee', firstWave: 5, cost: 2,
    base: S(115, 80, 16, 0, 12, 12, 1.3, 1.8, 0.9, 0.15),
    skill: { id: 'smokebomb', name: 'Smoke Bomb', desc: 'ระเบิดควันใบ้และทำให้มอนสเตอร์ช้าลง' },
    passive: { id: 'trapsense', name: 'Trap Sense', desc: 'ตรวจจับกับดักในระยะ 2.8 ช่องและปลดกับดัก' },
  },
};
export const ADV_LIST: AdvClass[] = ['knight', 'warrior', 'assassin', 'archer', 'mage', 'priest', 'paladin', 'rogue'];

export const HEROES: HeroDef[] = [
  { cls: 'knight', name: 'Brannoc Ironwall', title: 'โล่เหล็กแห่งราชธานี' },
  { cls: 'mage', name: 'Seraphine', title: 'จอมเวทแห่งหอคอยดารา' },
  { cls: 'priest', name: 'Sister Elowen', title: 'นักบุญแห่งแสงอรุณ' },
  { cls: 'archer', name: 'Lyra Swiftarrow', title: 'นักธนูไร้พลาด' },
  { cls: 'paladin', name: 'Sir Aldric', title: 'ผู้นำแสงสว่าง' },
  { cls: 'assassin', name: 'Vex Nightshade', title: 'เงามรณะ' },
  { cls: 'warrior', name: 'Kaelen Stormblade', title: 'ดาบพายุ' },
  { cls: 'rogue', name: 'Pip Quickfingers', title: 'มือไวไร้เทียมทาน' },
];

// ---------- traps ----------

export const TRAPS: Record<TrapType, TrapDef> = {
  spike: { id: 'spike', name: 'Spike Trap', thai: 'กับดักหนาม', cost: 60, unlock: 1, cooldown: 2, radius: 0.6, power: 55, dmgType: 'phys', color: 0xc9c2b4,
    desc: 'หนามพุ่งจากพื้นแทงศัตรูที่เหยียบ สร้างความเสียหายกายภาพสูง' },
  poison: { id: 'poison', name: 'Poison Vent', thai: 'ปล่องพิษ', cost: 80, unlock: 1, cooldown: 6, radius: 1.5, power: 3, dmgType: 'magic', color: 0x7cff4a,
    desc: 'พ่นหมอกพิษรัศมีกว้าง ศัตรูติดพิษสะสม 3 ชั้น' },
  flame: { id: 'flame', name: 'Flame Trap', thai: 'กับดักเพลิง', cost: 120, unlock: 2, cooldown: 5, radius: 1.4, power: 70, dmgType: 'magic', color: 0xff6a1a,
    desc: 'ระเบิดเพลิงวงกว้าง ความเสียหายเวทและติดไฟ 2 ชั้น' },
  frost: { id: 'frost', name: 'Frost Rune', thai: 'อักขระน้ำแข็ง', cost: 110, unlock: 2, cooldown: 7, radius: 1.3, power: 30, dmgType: 'magic', color: 0x7fe0ff,
    desc: 'ทำให้ช้าลง 45% หากศัตรูช้าอยู่แล้วจะถูกแช่แข็ง 1.6 วินาที' },
  healing: { id: 'healing', name: 'Healing Seal', thai: 'ผนึกเยียวยา', cost: 100, unlock: 2, cooldown: 1, radius: 2.2, power: 3, dmgType: 'true', color: 0x6dffb0,
    desc: 'ฟื้นฟูพลังชีวิตมอนสเตอร์รอบตราผนึก 3% ทุกวินาที' },
  lightning: { id: 'lightning', name: 'Lightning Tower', thai: 'หอสายฟ้า', cost: 180, unlock: 3, cooldown: 2.5, radius: 3.5, power: 80, dmgType: 'magic', color: 0x9fb8ff,
    desc: 'ยิงสายฟ้าลูกโซ่กระโดด 3 เป้าหมาย ช็อตศัตรูที่ช้าหรือแข็งได้แรงขึ้น' },
  gravity: { id: 'gravity', name: 'Gravity Rune', thai: 'อักขระแรงโน้มถ่วง', cost: 200, unlock: 3, cooldown: 9, radius: 3, power: 0, dmgType: 'true', color: 0xb46cff,
    desc: 'ดูดศัตรูรอบ 3 ช่องเข้าหาจุดศูนย์กลางและทำให้ช้าลง เหมาะกับคอมโบวงกว้าง' },
  curse: { id: 'curse', name: 'Curse Totem', thai: 'เสาคำสาป', cost: 220, unlock: 4, cooldown: 1, radius: 2.5, power: 25, dmgType: 'true', color: 0xd04cff,
    desc: 'สาปศัตรูในรัศมี ลดพลังโจมตีและพลังป้องกัน 25%' },
};
export const TRAP_LIST: TrapType[] = ['spike', 'poison', 'flame', 'frost', 'healing', 'lightning', 'gravity', 'curse'];

// ---------- rooms ----------

export const ROOMS: Record<RoomType, RoomDef> = {
  treasury: { type: 'treasury', name: 'Treasury', thai: 'คลังสมบัติ', category: 'economy', w: 3, h: 3, cost: { gold: 150 }, unlock: 1, maxCount: 4,
    desc: 'เก็บทองและผลิตทองทุก Wave', color: '#f2c14e',
    effect: (l) => `ทอง +${60 * l}/Wave • ความจุทอง +${1000 * l}` },
  manachamber: { type: 'manachamber', name: 'Mana Chamber', thai: 'ห้องมานา', category: 'economy', w: 3, h: 3, cost: { gold: 150 }, unlock: 1, maxCount: 4,
    desc: 'บ่อมานาผลิตมานาทุก Wave', color: '#4fb4ff',
    effect: (l) => `มานา +${60 * l}/Wave • ความจุมานา +${800 * l}` },
  crystalmine: { type: 'crystalmine', name: 'Crystal Mine', thai: 'เหมืองผลึก', category: 'economy', w: 3, h: 3, cost: { gold: 220 }, unlock: 1, maxCount: 3,
    desc: 'ขุดผลึกเวทมนตร์ทุก Wave', color: '#c77dff',
    effect: (l) => `ผลึก +${10 * l}/Wave` },
  workshop: { type: 'workshop', name: 'Workshop', thai: 'โรงช่าง', category: 'economy', w: 3, h: 3, cost: { gold: 250 }, unlock: 2, maxCount: 1,
    desc: 'ผลิตและพัฒนากับดัก', color: '#e08a3c',
    effect: (l) => `กับดักอัปเกรดได้ถึง Lv.${Math.min(5, l + 1)} • ช่องกับดัก +${l} • ราคากับดัก -${5 * l}%` },
  summoning: { type: 'summoning', name: 'Summoning Chamber', thai: 'ห้องอัญเชิญ', category: 'monster', w: 3, h: 3, cost: { gold: 200 }, unlock: 1, maxCount: 1,
    desc: 'จำเป็นสำหรับการอัญเชิญมอนสเตอร์', color: '#ff5c8a',
    effect: (l) => `มอนสเตอร์ใหม่เริ่มที่ Lv.${1 + 2 * (l - 1)} • ราคาอัญเชิญ -${6 * (l - 1)}%` },
  training: { type: 'training', name: 'Training Chamber', thai: 'ห้องฝึกฝน', category: 'monster', w: 3, h: 3, cost: { gold: 250 }, unlock: 2, maxCount: 1,
    desc: 'ใช้มานาเพิ่มเลเวลมอนสเตอร์', color: '#ff9f43',
    effect: (l) => `เลเวลสูงสุด ${8 + 8 * l} • EXP จากการต่อสู้ +${20 * l}% • ค่าฝึก -${5 * l}%` },
  evolution: { type: 'evolution', name: 'Evolution Chamber', thai: 'ห้องวิวัฒนาการ', category: 'monster', w: 3, h: 3, cost: { gold: 400, crystal: 40 }, unlock: 3, maxCount: 1,
    desc: 'วิวัฒนาการมอนสเตอร์สู่ร่างใหม่', color: '#6dff8f',
    effect: (l) => l >= 3 ? 'วิวัฒนาการได้ถึงขั้น ★★ Ascended' : 'วิวัฒนาการได้ขั้น ★ Evolved (Lv.3 ปลดล็อก ★★)' },
  library: { type: 'library', name: 'Research Library', thai: 'หอวิจัย', category: 'monster', w: 3, h: 3, cost: { gold: 300, crystal: 20 }, unlock: 2, maxCount: 1,
    desc: 'วิจัยเทคโนโลยีและเวทมนตร์', color: '#7aa2ff',
    effect: (l) => `วิจัยได้ถึงระดับ ${l}` },
  guardian: { type: 'guardian', name: 'Guardian Chamber', thai: 'ห้องประจำการ', category: 'defense', w: 3, h: 3, cost: { gold: 200 }, unlock: 1, maxCount: 3,
    desc: 'ห้องประจำการ เพิ่มจำนวนมอนสเตอร์และเสริมพลังผู้ที่ประจำในห้อง', color: '#ff6464',
    effect: (l) => `ประจำการ +${l + 1} ตัว • มอนสเตอร์ในห้อง ป้องกัน +${15 + 5 * l}% และฟื้นพลัง 1%/วิ` },
  trapcorridor: { type: 'trapcorridor', name: 'Trap Corridor', thai: 'ทางเดินกับดัก', category: 'defense', w: 1, h: 3, cost: { gold: 120 }, unlock: 1, maxCount: 6,
    desc: 'ทางเดินเสริมอักขระ กับดักที่วางในนี้แรงขึ้น', color: '#ffb35c',
    effect: (l) => `กับดักในทางเดิน พลัง +${30 + 10 * l}% • คูลดาวน์ -20%` },
  boss: { type: 'boss', name: 'Boss Chamber', thai: 'ห้องบอส', category: 'defense', w: 4, h: 4, cost: { gold: 600, crystal: 60 }, unlock: 3, maxCount: 2,
    desc: 'แต่งตั้งมอนสเตอร์ Lv.10 ขึ้นไปเป็นบอสประจำห้อง', color: '#ff3b3b',
    effect: (l) => `บอส พลังชีวิต +${60 + 15 * (l - 1)}% • โจมตี +${30 + 10 * (l - 1)}% • ต้านทานสถานะ 50%` },
  core: { type: 'core', name: 'Dungeon Core', thai: 'แกนดันเจี้ยน', category: 'core', w: 3, h: 3, cost: {}, unlock: 1, maxCount: 1,
    desc: 'หัวใจของดันเจี้ยน หากถูกทำลายจะพ่ายแพ้', color: '#c44dff',
    effect: () => '' },
};
export const BUILD_ROOMS: RoomType[] = [
  'treasury', 'manachamber', 'crystalmine', 'workshop',
  'summoning', 'training', 'evolution', 'library',
  'guardian', 'trapcorridor', 'boss',
];

// ---------- dungeon core ----------

export const CORE_LEVELS: CoreLevelDef[] = [
  { level: 1, name: 'Forgotten Cavern', thai: 'ถ้ำที่ถูกลืม', hp: 1500, cost: {}, bounds: [5, 9], deploy: 4, traps: 4,
    maxRarity: 'uncommon', roomMaxLevel: 2, difficulty: 0, color: 0x4fe3d0,
    unlockText: ['ห้องพื้นฐาน', 'มอนสเตอร์ Common / Uncommon', 'Spike Trap, Poison Vent'] },
  { level: 2, name: 'Monster Den', thai: 'รังอสูร', hp: 2600, cost: { gold: 1000, crystal: 50, soul: 20 }, bounds: [7, 10], deploy: 6, traps: 6,
    maxRarity: 'rare', roomMaxLevel: 3, difficulty: 0.06, color: 0x7dff6a,
    unlockText: ['พื้นที่ก่อสร้างขยาย', 'Workshop, Training Chamber, Research Library', 'มอนสเตอร์ Rare', 'Flame Trap, Frost Rune, Healing Seal', 'ประจำการ 6 ตัว'] },
  { level: 3, name: 'Cursed Labyrinth', thai: 'เขาวงกตต้องสาป', hp: 4200, cost: { gold: 2500, crystal: 140, soul: 90 }, bounds: [9, 11], deploy: 8, traps: 8,
    maxRarity: 'epic', roomMaxLevel: 4, difficulty: 0.12, color: 0xb36bff,
    unlockText: ['พื้นที่ก่อสร้างขยาย', 'Evolution Chamber, Boss Chamber', 'มอนสเตอร์ Epic', 'Lightning Tower, Gravity Rune', 'ประจำการ 8 ตัว'] },
  { level: 4, name: 'Abyssal Fortress', thai: 'ป้อมปราการห้วงลึก', hp: 6500, cost: { gold: 5000, crystal: 280, soul: 240 }, bounds: [11, 12], deploy: 10, traps: 10,
    maxRarity: 'legendary', roomMaxLevel: 5, difficulty: 0.18, color: 0x5a7dff,
    unlockText: ['พื้นที่ก่อสร้างขยาย', 'มอนสเตอร์ Legendary', 'Curse Totem', 'ห้องอัปเกรดได้ Lv.5', 'ประจำการ 10 ตัว'] },
  { level: 5, name: 'Demonic Citadel', thai: 'ป้อมปีศาจ', hp: 9500, cost: { gold: 9000, crystal: 500, soul: 550 }, bounds: [13, 14], deploy: 12, traps: 12,
    maxRarity: 'mythic', roomMaxLevel: 5, difficulty: 0.24, color: 0xff5530,
    unlockText: ['พื้นที่ก่อสร้างขยาย', 'มอนสเตอร์ Mythic', 'ห้องบอสห้องที่ 2', 'ประจำการ 12 ตัว'] },
  { level: 6, name: 'Netherworld Dominion', thai: 'อาณาจักรยมโลก', hp: 14000, cost: { gold: 15000, crystal: 850, soul: 1200 }, bounds: [15, 15], deploy: 14, traps: 14,
    maxRarity: 'mythic', roomMaxLevel: 5, difficulty: 0.3, color: 0xff3df0,
    unlockText: ['พื้นที่ทั้งหมดของยมโลก', 'พลังแกน +50% ทุกด้าน', 'ประจำการ 14 ตัว'] },
];

// ---------- research ----------

const RC = (t: number) => ({ crystal: [25, 55, 100, 160, 250][t - 1], gold: [100, 250, 500, 900, 1500][t - 1] });

export const RESEARCH_BRANCHES: { id: ResearchDef['branch']; name: string; thai: string; color: string }[] = [
  { id: 'infra', name: 'Dungeon Infrastructure', thai: 'โครงสร้างดันเจี้ยน', color: '#c9a36a' },
  { id: 'prod', name: 'Resource Production', thai: 'การผลิตทรัพยากร', color: '#f2c14e' },
  { id: 'monster', name: 'Monster Enhancement', thai: 'เสริมพลังมอนสเตอร์', color: '#ff6a6a' },
  { id: 'trap', name: 'Trap Enhancement', thai: 'เสริมพลังกับดัก', color: '#ffa94d' },
  { id: 'dark', name: 'Dark Magic', thai: 'เวทมนตร์มืด', color: '#c77dff' },
  { id: 'core', name: 'Dungeon Core Enhancement', thai: 'เสริมพลังแกน', color: '#5fe3d0' },
];

export const RESEARCH: ResearchDef[] = [
  { id: 'i1', branch: 'infra', tier: 1, name: 'Efficient Excavation', thai: 'ขุดเจาะชำนาญ', desc: 'ค่าขุดลดลง 50%', cost: RC(1) },
  { id: 'i2', branch: 'infra', tier: 2, name: 'Reinforced Doors', thai: 'ประตูเสริมเหล็ก', desc: 'ประตูพลังชีวิต +100%', cost: RC(2) },
  { id: 'i3', branch: 'infra', tier: 3, name: 'Expanded Barracks', thai: 'ค่ายทหารขยาย', desc: 'ประจำการมอนสเตอร์ +2 ตัว', cost: RC(3) },
  { id: 'i4', branch: 'infra', tier: 4, name: 'Master Masonry', thai: 'ช่างหินระดับปรมาจารย์', desc: 'ราคาสร้างและอัปเกรดห้อง -20%', cost: RC(4) },
  { id: 'i5', branch: 'infra', tier: 5, name: 'Labyrinthine Design', thai: 'ออกแบบเขาวงกต', desc: 'นักผจญภัยเคลื่อนที่ช้าลง 12% และประตูแข็งแรงขึ้นอีก 50%', cost: RC(5) },

  { id: 'p1', branch: 'prod', tier: 1, name: 'Gold Veins', thai: 'สายแร่ทองคำ', desc: 'รายได้ทองต่อ Wave +25%', cost: RC(1) },
  { id: 'p2', branch: 'prod', tier: 2, name: 'Mana Wellspring', thai: 'ตาน้ำมานา', desc: 'รายได้มานาต่อ Wave +25%', cost: RC(2) },
  { id: 'p3', branch: 'prod', tier: 3, name: 'Crystal Resonance', thai: 'สั่นพ้องผลึก', desc: 'รายได้ผลึกต่อ Wave +35%', cost: RC(3) },
  { id: 'p4', branch: 'prod', tier: 4, name: "Plunderer's Tithe", thai: 'ภาษีโจรสลัด', desc: 'ทองจากนักผจญภัยที่พ่ายแพ้ +50%', cost: RC(4) },
  { id: 'p5', branch: 'prod', tier: 5, name: 'Soul Harvest', thai: 'เก็บเกี่ยววิญญาณ', desc: 'วิญญาณที่ได้รับ +50%', cost: RC(5) },

  { id: 'm1', branch: 'monster', tier: 1, name: 'Dark Vitality', thai: 'พลังชีวิตแห่งความมืด', desc: 'มอนสเตอร์พลังชีวิต +15%', cost: RC(1) },
  { id: 'm2', branch: 'monster', tier: 2, name: 'Savage Strength', thai: 'พละกำลังป่าเถื่อน', desc: 'มอนสเตอร์พลังโจมตี +12%', cost: RC(2) },
  { id: 'm3', branch: 'monster', tier: 3, name: 'Arcane Affinity', thai: 'สัมพันธ์เวท', desc: 'มอนสเตอร์เริ่มด้วยมานา 40% และได้มานาเร็วขึ้น 20%', cost: RC(3) },
  { id: 'm4', branch: 'monster', tier: 4, name: 'Feral Swiftness', thai: 'ความว่องไวดุร้าย', desc: 'ความเร็วโจมตี +12% ความเร็วเคลื่อนที่ +10%', cost: RC(4) },
  { id: 'm5', branch: 'monster', tier: 5, name: 'Abyssal Regeneration', thai: 'ฟื้นฟูห้วงลึก', desc: 'มอนสเตอร์ฟื้นพลังชีวิต 1.5% ต่อวินาที', cost: RC(5) },

  { id: 't1', branch: 'trap', tier: 1, name: 'Honed Mechanisms', thai: 'กลไกคมกริบ', desc: 'ความเสียหายกับดัก +25%', cost: RC(1) },
  { id: 't2', branch: 'trap', tier: 2, name: 'Quick Reset', thai: 'รีเซ็ตไว', desc: 'คูลดาวน์กับดัก -20%', cost: RC(2) },
  { id: 't3', branch: 'trap', tier: 3, name: 'Concealment Runes', thai: 'อักขระอำพราง', desc: 'Rogue ตรวจจับกับดักได้ใกล้ลง 40% และปลดช้าลง', cost: RC(3) },
  { id: 't4', branch: 'trap', tier: 4, name: 'Elemental Infusion', thai: 'ผสานธาตุ', desc: 'สถานะจากกับดักนานขึ้น 40% และช่องกับดัก +2', cost: RC(4) },
  { id: 't5', branch: 'trap', tier: 5, name: 'Overcharge', thai: 'โอเวอร์ชาร์จ', desc: 'หอสายฟ้า +2 ลูกโซ่ อักขระแรงโน้มถ่วงรัศมี +30% กับดักเพลิงทิ้งพื้นไฟ', cost: RC(5) },

  { id: 'd1', branch: 'dark', tier: 1, name: 'Lingering Hex', thai: 'คำสาปยืดเยื้อ', desc: 'สถานะผิดปกติบนนักผจญภัยนานขึ้น 30%', cost: RC(1) },
  { id: 'd2', branch: 'dark', tier: 2, name: 'Soul Siphon', thai: 'สูบวิญญาณ', desc: 'มอนสเตอร์ทุกตัวดูดพลังชีวิต 10%', cost: RC(2) },
  { id: 'd3', branch: 'dark', tier: 3, name: 'Enfeeble', thai: 'บั่นทอน', desc: 'นักผจญภัยเข้าดันเจี้ยนด้วยพลังป้องกัน -12%', cost: RC(3) },
  { id: 'd4', branch: 'dark', tier: 4, name: 'Necromancy', thai: 'ศาสตร์คืนชีพ', desc: 'นักผจญภัยที่ตายมีโอกาส 25% ลุกขึ้นเป็น Skeleton Thrall', cost: RC(4) },
  { id: 'd5', branch: 'dark', tier: 5, name: 'Dread Dominion', thai: 'อาณาจักรสยอง', desc: 'การรักษาของนักผจญภัย -40% และได้มานาช้าลง 20%', cost: RC(5) },

  { id: 'c1', branch: 'core', tier: 1, name: 'Core Fortification', thai: 'เสริมเกราะแกน', desc: 'พลังชีวิตแกน +40%', cost: RC(1) },
  { id: 'c2', branch: 'core', tier: 2, name: 'Core Sentinel', thai: 'แกนพิทักษ์', desc: 'แกนยิงลูกพลังมืดใส่ศัตรูในระยะ 4.5 ช่อง', cost: RC(2) },
  { id: 'c3', branch: 'core', tier: 3, name: 'Soul Conduit', thai: 'ท่อวิญญาณ', desc: 'ค่าวิญญาณในการอัปเกรดแกน -25%', cost: RC(3) },
  { id: 'c4', branch: 'core', tier: 4, name: "Overlord's Wrath", thai: 'โทสะจอมมาร', desc: 'เมื่อแกนเหลือพลังชีวิตต่ำกว่า 50% ปล่อยคลื่นกระแทกสตันศัตรู 2.5 วินาที (ครั้งละ Wave)', cost: RC(4) },
  { id: 'c5', branch: 'core', tier: 5, name: 'Abyssal Pulse', thai: 'ชีพจรห้วงลึก', desc: 'ลูกพลังของแกนกระโดด 3 เป้าหมาย ความเสียหาย +50% และแกนฟื้นฟู 1%/วิ', cost: RC(5) },
];

export const STATUS_INFO: Record<string, { thai: string; color: string; debuff: boolean }> = {
  burn: { thai: 'เผาไหม้', color: '#ff7a1a', debuff: true },
  poison: { thai: 'พิษ', color: '#7cff4a', debuff: true },
  freeze: { thai: 'แช่แข็ง', color: '#8fe8ff', debuff: true },
  slow: { thai: 'ช้าลง', color: '#5aa8ff', debuff: true },
  stun: { thai: 'มึนงง', color: '#ffe14a', debuff: true },
  curse: { thai: 'คำสาป', color: '#c45cff', debuff: true },
  armorbreak: { thai: 'เกราะแตก', color: '#c9a36a', debuff: true },
  silence: { thai: 'ใบ้', color: '#d0d0ff', debuff: true },
  taunt: { thai: 'ถูกยั่วยุ', color: '#ff4040', debuff: true },
  shield: { thai: 'โล่', color: '#e6f0ff', debuff: false },
  haste: { thai: 'เร่งความเร็ว', color: '#7affd4', debuff: false },
  fortify: { thai: 'ป้อมปราการ', color: '#ffd27a', debuff: false },
  stealth: { thai: 'ล่องหน', color: '#9aa0b8', debuff: false },
  rage: { thai: 'โทสะ', color: '#ff5040', debuff: false },
  stone: { thai: 'ร่างหิน', color: '#a0a0a0', debuff: false },
};

export function rarityAllowed(r: Rarity, coreLevel: number): boolean {
  const max = CORE_LEVELS[coreLevel - 1].maxRarity;
  return RARITY[r].order <= RARITY[max].order;
}

export const ROOM_ICONS: Record<RoomType, string> = {
  treasury: 'coin', manachamber: 'mana', crystalmine: 'crystal', workshop: 'gear',
  summoning: 'pentagram', training: 'sword', evolution: 'dna', library: 'book',
  guardian: 'shield', trapcorridor: 'trap', boss: 'crown', core: 'core',
};
