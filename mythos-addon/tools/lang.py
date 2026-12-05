"""
Text for Mythos Companions (en_US and zh_CN). Keys under "mythos." are used by the scripts through
rawtext translation; the others are standard pack, item, entity and interaction names.
Values are single lines: the scripts compose multi-line text themselves.
"""

EN = {
    # ------------------------------------------------------------- pack, items, entities
    "pack.name": "Mythos Companions",
    "pack.description": "Summon companions from myth and legend. 001: The Long (龍), the imperial dragon.",
    "item.mythos:jade_seal.name": "Jade Seal of the Long",
    "item.mythos:ruyi_scepter.name": "Ruyi Scepter",
    "entity.mythos:long.name": "The Long",
    "action.interact.mythos.commune": "Commune",
    "entity.mythos:vfx_sigil.name": "Celestial Sigil",
    "entity.mythos:vfx_cloud.name": "Auspicious Cloud",
    "entity.mythos:vfx_xiangyun.name": "Xiangyun Cloud",
    "entity.mythos:vfx_pillar.name": "Celestial Peak",
    "entity.mythos:vfx_spire.name": "Ascension Spire",
    "entity.mythos:vfx_rock.name": "Floating Rock",
    "entity.mythos:vfx_coin.name": "Ancient Coin",
    "entity.mythos:vfx_ingot.name": "Gold Ingot",
    "entity.mythos:vfx_treasure.name": "Imperial Treasure",
    "entity.mythos:vfx_storm.name": "Heavenly Storm",
    "entity.mythos:vfx_lightning.name": "Heavenly Lightning",
    "entity.mythos:vfx_pearl.name": "Radiant Dragon Pearl",
    "entity.mythos:vfx_ring.name": "Shockwave",
    "entity.mythos:vfx_beam.name": "Golden Beam",

    # ------------------------------------------------------------- The Long
    "mythos.long.name": "The Long · 龍",
    "mythos.long.lore": "Lord of rain and rivers, bringer of fortune, guardian of emperors. The Long answers only "
                        "to the bearer of its jade seal: it coils about its master, rides the clouds and commands "
                        "the storm.",
    "mythos.long.ability.flight": "Celestial Flight",
    "mythos.long.ability.mountain": "Mountain Ascension",
    "mythos.long.ability.mandate": "Mandate of Heaven",
    "mythos.long.ability.prosperity": "Infinite Prosperity",
    "mythos.long.ability.empire": "Celestial Empire",
    "mythos.long.ability.flight.desc": "The Long swells to a mighty size and carries you through the sky. Look "
                                       "to steer, move to fly, jump to rise; sneak or use the Ruyi Scepter to "
                                       "land. Speed builds while you fly straight. Its cooldown starts when you "
                                       "land.",
    "mythos.long.ability.mountain.desc": "The Long rears up and slams the earth. A line of ever larger karst "
                                         "spires erupts toward the nearest enemy, branching toward others, and "
                                         "hurls them into the air.",
    "mythos.long.ability.mandate.desc": "The Long soars into the sky and calls a thunderstorm. It circles "
                                        "beneath the clouds while heavenly lightning strikes the enemies around "
                                        "you, then descends. Needs open sky above you.",
    "mythos.long.ability.prosperity.desc": "A ritual about the raised Dragon Pearl: ancient coins, gold ingots "
                                           "and imperial treasures orbit and are drawn in, then the Pearl bursts "
                                           "into a shower of real gold, emeralds and diamonds.",
    "mythos.long.ability.empire.desc": "The ultimate. The Long becomes colossal, monumental peaks rise in a "
                                       "ring and golden beams pierce the heavens. Coiled about a giant radiant "
                                       "Pearl it gathers the power of the empire and unleashes it: lightning "
                                       "on every foe, a vast shockwave and the Emperor's blessing. Needs open "
                                       "sky above you.",
    "mythos.long.empire.subtitle": "§eThe Mandate of Heaven is yours",

    # ------------------------------------------------------------- HUD
    "mythos.hud.ready": "Ready",
    "mythos.hud.active": "unleashed",
    "mythos.hud.arriving": "Answering your call…",
    "mythos.hud.departing": "Returning to the clouds…",
    "mythos.hud.flight_hint": "Look + move: fly · Jump: rise · Sneak: land",
    "mythos.hud.hint_summon": "Use the Jade Seal to summon The Long",

    # ------------------------------------------------------------- messages
    "mythos.msg.welcome": "§6✦ The Long (龍) answers your call. §fUse the §aJade Seal§f to summon or dismiss it, "
                          "the §eRuyi Scepter§f to unleash the selected power, and crouch to choose the next "
                          "power. Sneak and use the seal, or look at your dragon and Commune, to open the "
                          "Celestial Codex.",
    "mythos.msg.already": "Your companion is already here.",
    "mythos.msg.summon_failed": "The summoning failed here. Try again in an open place.",
    "mythos.msg.none": "Summon your companion first: use the Jade Seal.",
    "mythos.msg.busy_arriving": "Wait until the summoning is complete.",
    "mythos.msg.busy": "%s is still unfolding.",
    "mythos.msg.unavailable": "Your companion cannot do that right now.",
    "mythos.msg.cooldown": "%s is gathering power: %s s",
    "mythos.msg.riding": "Dismount first.",
    "mythos.msg.need_sky": "This power needs open sky above you.",
    "mythos.msg.not_yours": "This dragon answers to another master.",
    "mythos.msg.items_given": "The Jade Seal and the Ruyi Scepter are yours.",
    "mythos.msg.items_have": "You already carry both relics.",
    "mythos.msg.selected": "Selected: %s",
    "mythos.msg.settings_saved": "Settings saved.",
    "mythos.msg.cooldowns_reset": "Every power is ready again.",

    # ------------------------------------------------------------- Codex
    "mythos.codex.title": "Celestial Codex",
    "mythos.codex.controls": "§6Controls§r — Jade Seal: summon or dismiss (sneak + use: Codex). Ruyi Scepter: "
                             "unleash the selected power. Crouch: next power. Look at your dragon and Commune: "
                             "Codex.",
    "mythos.codex.summon": "Summon The Long",
    "mythos.codex.dismiss": "Dismiss The Long",
    "mythos.codex.abilities": "Powers",
    "mythos.codex.settings": "Settings",
    "mythos.codex.items": "Receive the relics",
    "mythos.codex.abilities_title": "Powers of The Long",
    "mythos.codex.abilities_body": "Choose a power to read about it, select it for the Ruyi Scepter, or unleash "
                                   "it at once.",
    "mythos.codex.back": "Back",
    "mythos.codex.select": "Select for the scepter",
    "mythos.codex.use_now": "Unleash now",
    "mythos.codex.cooldown_info": "Cooldown: %s s",
    "mythos.codex.status.ready": "Ready",
    "mythos.codex.status.active": "Unleashed",
    "mythos.codex.status.cooldown": "Gathering power: %s s",
    "mythos.codex.status.selected": "selected",

    # ------------------------------------------------------------- settings
    "mythos.settings.title": "Codex Settings",
    "mythos.settings.cycle": "Crouch to choose the next power",
    "mythos.settings.cycle.always": "Always (while summoned)",
    "mythos.settings.cycle.holding": "Only while holding the Ruyi Scepter",
    "mythos.settings.cycle.off": "Off",
    "mythos.settings.hud": "Status display",
    "mythos.settings.hud.smart": "Smart (relics in hand, powers, changes)",
    "mythos.settings.hud.always": "Always",
    "mythos.settings.hud.off": "Off",
    "mythos.settings.cine": "Cinematic camera",
    "mythos.settings.cine.smart": "Smart (first summon and the ultimate)",
    "mythos.settings.cine.always": "Always (every summon and the ultimate)",
    "mythos.settings.cine.off": "Off",
    "mythos.settings.shake": "Camera shake",
    "mythos.settings.save": "Save",
}

ZH = {
    "pack.name": "神话伙伴",
    "pack.description": "召唤神话与传说中的伙伴。001：龍，帝王之龙。",
    "item.mythos:jade_seal.name": "龍之玉玺",
    "item.mythos:ruyi_scepter.name": "如意",
    "entity.mythos:long.name": "龍",
    "action.interact.mythos.commune": "心意相通",
    "entity.mythos:vfx_sigil.name": "天之符印",
    "entity.mythos:vfx_cloud.name": "祥云",
    "entity.mythos:vfx_xiangyun.name": "祥云纹",
    "entity.mythos:vfx_pillar.name": "天柱峰",
    "entity.mythos:vfx_spire.name": "升腾石笋",
    "entity.mythos:vfx_rock.name": "浮石",
    "entity.mythos:vfx_coin.name": "古钱",
    "entity.mythos:vfx_ingot.name": "金元宝",
    "entity.mythos:vfx_treasure.name": "御宝",
    "entity.mythos:vfx_storm.name": "天之风暴",
    "entity.mythos:vfx_lightning.name": "天雷",
    "entity.mythos:vfx_pearl.name": "龙珠",
    "entity.mythos:vfx_ring.name": "冲击波",
    "entity.mythos:vfx_beam.name": "金光",

    "mythos.long.name": "龍",
    "mythos.long.lore": "雨水与江河之主，福运之使，帝王之守护。龍只听命于持其玉玺之人：它盘绕主人身侧，乘云而行，号令风雷。",
    "mythos.long.ability.flight": "腾云驾雾",
    "mythos.long.ability.mountain": "群峰拔地",
    "mythos.long.ability.mandate": "天命雷霆",
    "mythos.long.ability.prosperity": "富贵无边",
    "mythos.long.ability.empire": "天朝盛世",
    "mythos.long.ability.flight.desc": "龍化身巨龙，载你翱翔天际。转动视角掌控方向，移动以飞行，跳跃以上升；潜行或使用如意即可降落。直线飞行时速度会逐渐加快。降落后开始冷却。",
    "mythos.long.ability.mountain.desc": "龍人立而起，重击大地。一列越来越高的石笋朝最近的敌人破土而出，并分支冲向其他敌人，将它们掀上半空。",
    "mythos.long.ability.mandate.desc": "龍腾空而起，召来雷暴。它在云下盘旋，天雷劈向你周围的敌人，随后降回你身边。需要头顶有开阔的天空。",
    "mythos.long.ability.prosperity.desc": "围绕高举的龙珠举行仪式：古钱、金元宝与御宝环绕飞旋并被吸入龙珠，随后龙珠迸发，洒下真正的黄金、绿宝石与钻石。",
    "mythos.long.ability.empire.desc": "终极之力。龍化为擎天巨龙，巍峨群峰环列而起，金光直贯九霄。它盘绕巨大的光明龙珠，汇聚天朝之力并一举释放：天雷劈向所有敌人，冲击波横扫四方，并赐予你帝王之福。需要头顶有开阔的天空。",
    "mythos.long.empire.subtitle": "§e天命所归",

    "mythos.hud.ready": "就绪",
    "mythos.hud.active": "施展中",
    "mythos.hud.arriving": "正在响应你的召唤……",
    "mythos.hud.departing": "正返回云端……",
    "mythos.hud.flight_hint": "视角 + 移动：飞行 · 跳跃：上升 · 潜行：降落",
    "mythos.hud.hint_summon": "使用龍之玉玺召唤龍",

    "mythos.msg.welcome": "§6✦ 龍响应了你的召唤。§f使用§a龍之玉玺§f召唤或遣返它，使用§e如意§f施展所选之力，下蹲切换下一种力量。潜行时使用玉玺，或看向你的龙并选择“心意相通”，即可打开天书。",
    "mythos.msg.already": "你的伙伴已经在这里了。",
    "mythos.msg.summon_failed": "此处无法完成召唤，请到开阔处再试。",
    "mythos.msg.none": "请先使用龍之玉玺召唤你的伙伴。",
    "mythos.msg.busy_arriving": "请等待召唤完成。",
    "mythos.msg.busy": "%s 正在施展中。",
    "mythos.msg.unavailable": "你的伙伴此刻无法这样做。",
    "mythos.msg.cooldown": "%s 正在蓄力：%s 秒",
    "mythos.msg.riding": "请先下坐骑。",
    "mythos.msg.need_sky": "此力量需要头顶有开阔的天空。",
    "mythos.msg.not_yours": "这条龙另有其主。",
    "mythos.msg.items_given": "龍之玉玺与如意已归你所有。",
    "mythos.msg.items_have": "你已携带两件圣物。",
    "mythos.msg.selected": "已选择：%s",
    "mythos.msg.settings_saved": "设置已保存。",
    "mythos.msg.cooldowns_reset": "所有力量都已就绪。",

    "mythos.codex.title": "天书",
    "mythos.codex.controls": "§6操作§r —— 龍之玉玺：召唤或遣返（潜行 + 使用：天书）。如意：施展所选之力。下蹲：切换下一种力量。看向你的龙并选择“心意相通”：天书。",
    "mythos.codex.summon": "召唤龍",
    "mythos.codex.dismiss": "遣返龍",
    "mythos.codex.abilities": "神通",
    "mythos.codex.settings": "设置",
    "mythos.codex.items": "领取圣物",
    "mythos.codex.abilities_title": "龍之神通",
    "mythos.codex.abilities_body": "选择一种力量以查看说明、设为如意的施展对象，或立即施展。",
    "mythos.codex.back": "返回",
    "mythos.codex.select": "设为如意施展",
    "mythos.codex.use_now": "立即施展",
    "mythos.codex.cooldown_info": "冷却时间：%s 秒",
    "mythos.codex.status.ready": "就绪",
    "mythos.codex.status.active": "施展中",
    "mythos.codex.status.cooldown": "蓄力中：%s 秒",
    "mythos.codex.status.selected": "已选择",

    "mythos.settings.title": "天书设置",
    "mythos.settings.cycle": "下蹲切换下一种力量",
    "mythos.settings.cycle.always": "始终（召唤期间）",
    "mythos.settings.cycle.holding": "仅在手持如意时",
    "mythos.settings.cycle.off": "关闭",
    "mythos.settings.hud": "状态显示",
    "mythos.settings.hud.smart": "智能（手持圣物、施展、变化时）",
    "mythos.settings.hud.always": "始终",
    "mythos.settings.hud.off": "关闭",
    "mythos.settings.cine": "电影镜头",
    "mythos.settings.cine.smart": "智能（首次召唤与终极之力）",
    "mythos.settings.cine.always": "始终（每次召唤与终极之力）",
    "mythos.settings.cine.off": "关闭",
    "mythos.settings.shake": "镜头震动",
    "mythos.settings.save": "保存",
}

LANGS = {"en_US": EN, "zh_CN": ZH}

assert set(EN) == set(ZH), sorted(set(EN) ^ set(ZH))
