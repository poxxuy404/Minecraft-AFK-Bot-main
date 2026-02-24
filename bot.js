'use strict'

// ════════════════════════════════════════════════════════════════════════════
//  ULTRA BOT v6.1 — Fixed & Cleaned
// ════════════════════════════════════════════════════════════════════════════

const mineflayer  = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { GoalNear, GoalFollow, GoalBlock, GoalXZ } = goals
const Vec3        = require('vec3')
const fs          = require('fs')
const path        = require('path')
const express     = require('express')
const http        = require('http')
const { Server }  = require('socket.io')

// ─── CONFIG ──────────────────────────────────────────────────────────────────
const DEFAULTS = {
  bot: {
    host:           'straindez.net',
    port:           25565,
    username:       'yangfanfan',
    version:        false,
    auth:           'offline',
    reconnect:      true,
    reconnectDelay: 5000,
    maxReconnects:  20,
  },
  dashboard: { port: 3001, password: 'bunyod20090406' },
  discord:   { token: '', channelId: '', prefix: '!', enabled: false },
  pvp: {
    attackRange: 3.5, critRange: 2.5, attackCooldown: 580, wtapDelay: 55,
    strafeInterval: 750, fleeHp: 5, eatHp: 14, bowKiteMin: 8, bowKiteMax: 15,
    shieldBlock: true, autoTotem: true, autoArmor: true,
    killAura: false, killAuraRange: 6,
  },
  mining: {
    targetBlocks: [
      'diamond_ore','deepslate_diamond_ore','iron_ore','deepslate_iron_ore',
      'gold_ore','deepslate_gold_ore','emerald_ore','coal_ore','lapis_ore','ancient_debris',
    ],
    maxDistance: 32, branchY: -57, chestDump: true,
  },
  farming: { crops: ['wheat','carrots','potatoes','beetroots'], autoReplant: true, scanRadius: 24 },
  inventory: {
    trashItems: ['cobblestone','dirt','gravel','sand','netherrack','diorite','andesite','granite','tuff','deepslate'],
    trashThreshold: 32,
    keepItems: ['totem_of_undying','golden_apple','enchanted_golden_apple'],
    autoSort: true, dumpChestRadius: 16,
  },
  guard: { enabled: false, guardRadius: 20, alertOwner: true },
  afk: {
    enabled: true,
    returnRadius: 5,
    returnInterval: 3000,
    lookInterval: 8000,
    lookRandom: true,
    announceAfk: true,
    afkMessage: 'AFK...',
    returnMessage: 'Qaytdim!',
  },
  antiAfk: { enabled: true, interval: 240000, jumpChance: 0.4, chatChance: 0.1 },
  npc: {
    enabled: true,
    replyDelay: [800, 2500],
  },
  owners: ['FingoxenPro'],
}

// ─── CONFIG MANAGER ───────────────────────────────────────────────────────────
class ConfigManager {
  constructor(filePath) { this.filePath = filePath; this.data = {}; this.load() }
  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        this.data = this._merge(DEFAULTS, JSON.parse(fs.readFileSync(this.filePath, 'utf8')))
      } else {
        this.data = JSON.parse(JSON.stringify(DEFAULTS))
        this.save()
      }
    } catch(e) {
      console.error('[Config]', e.message)
      this.data = JSON.parse(JSON.stringify(DEFAULTS))
    }
  }
  save() { try { fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2)) } catch(e) {} }
  get(k) { return k ? (this.data[k] || {}) : this.data }
  set(sec, key, val) {
    if (!this.data[sec]) this.data[sec] = {}
    this.data[sec][key] = val
    this.save()
  }
  _merge(a, b) {
    const o = { ...a }
    for (const k of Object.keys(b)) {
      o[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]))
        ? this._merge(a[k] || {}, b[k]) : b[k]
    }
    return o
  }
}

// ─── LOGGER ───────────────────────────────────────────────────────────────────
const COL = {
  r:'\x1b[0m', y:'\x1b[33m', g:'\x1b[32m', c:'\x1b[36m',
  m:'\x1b[35m', gr:'\x1b[90m', b:'\x1b[34m', red:'\x1b[31m',
}
const LVC = {
  INFO:COL.c, WARN:COL.y, ERROR:COL.red, DEBUG:COL.gr,
  SUCCESS:COL.g, PVP:COL.m, MINE:COL.y, FARM:COL.g, AFK:COL.b,
}
const logBuf = []
let fileStream = null
try {
  const ld = path.join(process.cwd(), 'logs')
  if (!fs.existsSync(ld)) fs.mkdirSync(ld, { recursive: true })
  fileStream = fs.createWriteStream(
    path.join(ld, `bot-${new Date().toISOString().slice(0,10)}.log`), { flags: 'a' }
  )
} catch(e) {}

class Logger {
  constructor(p = 'BOT') { this.p = p }
  _log(lv, msg) {
    const ts  = new Date().toLocaleTimeString('uz-UZ', { hour12: false })
    const col = LVC[lv] || ''
    console.log(`${col}[${ts}] [${lv}]${COL.r} ${COL.gr}[${this.p}]${COL.r} ${msg}`)
    if (fileStream) fileStream.write(`[${ts}] [${lv}] [${this.p}] ${msg}\n`)
    const entry = { ts, level: lv, prefix: this.p, msg, time: Date.now() }
    logBuf.unshift(entry)
    if (logBuf.length > 300) logBuf.pop()
    if (global._dashboard) global._dashboard.io.emit('log', entry)
  }
  info(m)    { this._log('INFO',    m) }
  warn(m)    { this._log('WARN',    m) }
  error(m)   { this._log('ERROR',   m) }
  success(m) { this._log('SUCCESS', m) }
  pvp(m)     { this._log('PVP',     m) }
  mine(m)    { this._log('MINE',    m) }
  farm(m)    { this._log('FARM',    m) }
  afk(m)     { this._log('AFK',     m) }
  static buf() { return logBuf }
}
const logger = new Logger('BOT')

// ─── UTILS ────────────────────────────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms))
const rnd   = arr => arr[Math.floor(Math.random() * arr.length)]

// ─── SMART REPLY ─────────────────────────────────────────────────────────────
// FAQAT bot nomiga murojaat qilinsa YOKI savol belgisi bo'lsa javob beradi
const REPLIES = {
  greet:  ['Salom!', 'Hey!', 'Assalomu alaykum!', 'Ha, kelding!'],
  bye:    ["Xayr!", "Ko'rishguncha!", "Omon bo'l!"],
  howAre: ["Yaxshi, rahmat!", "Zo'r, AFK daman :)", "Normal."],
  whatDo: ["AFK daman hozir.", "Dam olyapman.", "Hech narsa."],
  trade:  ["Nima savdo?", "Nima kerak?", "Aytingchi."],
  help:   ["Nimada yordam kerak?", "Aytingchi."],
  rules:  ["PvP ruxsat, grif yo'q.", "Odob saqlash — asosiy qoida."],
  ip:     ["IP — admindan so'rang.", "Server IPni owner beradi."],
  thanks: ["Marhamat!", "Xush!", "Ok :)"],
  pvp:    ["Hozir AFK daman.", "Keyinroq."],
  admin:  ["Admin bilan gaplashing.", "Owner bilan bog'laning."],
  afk:    ["Ha, AFK daman.", "AFK... lekin eshitvotman :)", "Sezdim."],
  dk:     ["Bilmadim.", "Hmm...", "Qiziq."],
  def:    ["Ok.", "Ha.", "Tushundim.", "Mayli."],
}

function smartReply(bot, msg, sender) {
  const m  = msg.toLowerCase()
  const bn = bot.username.toLowerCase()

  // Bot nomiga murojaat yoki savol belgisi?
  const toBot  = m.includes(bn) || m.includes('@'+bn) || /^bot[, !?]|^bot$/i.test(m.trim())
  const isQ    = m.includes('?')

  // Ikkalasi ham yo'q — javob berma
  if (!toBot && !isQ) return null

  // Koordinat
  if (/qayer|koord|\bpos\b|location/i.test(m)) {
    const p = bot.entity.position
    return `X:${Math.floor(p.x)} Y:${Math.floor(p.y)} Z:${Math.floor(p.z)}`
  }
  // HP
  if (/\bhp\b|health|\bcan\b|sog'/i.test(m)) {
    return `HP:${Math.round(bot.health)}/20, Ovqat:${Math.round(bot.food)}/20`
  }
  // Vaqt
  if (/\bvaqt\b|\bsoat\b|\btime\b/i.test(m)) {
    return `Soat ${new Date().toLocaleTimeString('uz-UZ', { hour12: false })}`
  }
  // Salom
  if (/salom|hello|hey\b|assalom/i.test(m)) return rnd(REPLIES.greet)
  // Xayr
  if (/xayr|\bbye\b|ko'rishguncha/i.test(m)) return rnd(REPLIES.bye)
  // Qalay
  if (/qalay|yaxshimis|naqilsan|kayfiyat/i.test(m)) return rnd(REPLIES.howAre)
  // Nima qilyapsan
  if (/nima.*qil|nima.*yap|doing|what.*up/i.test(m)) return rnd(REPLIES.whatDo)
  // Rahmat
  if (/rahmat|thanks\b|tashakkur|barakalla/i.test(m)) return rnd(REPLIES.thanks)
  // Savdo
  if (/trade|savdo|sotib|almash/i.test(m)) return rnd(REPLIES.trade)
  // Yordam
  if (/yordam|\bhelp\b|komak/i.test(m)) return rnd(REPLIES.help)
  // Qoidalar
  if (/qoida|\brule/i.test(m)) return rnd(REPLIES.rules)
  // IP
  if (/\bip\b|server.*ip/i.test(m)) return rnd(REPLIES.ip)
  // Admin
  if (/admin|owner/i.test(m)) return rnd(REPLIES.admin)
  // PvP
  if (/pvp|duel|\bur\b|fight/i.test(m)) return rnd(REPLIES.pvp)
  // AFK
  if (/\bafk\b|uxlayap/i.test(m)) return rnd(REPLIES.afk)

  if (toBot) return rnd(REPLIES.def)
  return rnd(REPLIES.dk)
}

// ─── EQUIPMENT ────────────────────────────────────────────────────────────────
const TOOLS = {
  sword:   ['netherite_sword','diamond_sword','iron_sword','stone_sword','wooden_sword','golden_sword'],
  axe:     ['netherite_axe','diamond_axe','iron_axe','stone_axe','wooden_axe','golden_axe'],
  pickaxe: ['netherite_pickaxe','diamond_pickaxe','iron_pickaxe','stone_pickaxe','wooden_pickaxe'],
  bow:     ['bow'],
}
const ARMOR_LIST = {
  head:  ['netherite_helmet','diamond_helmet','iron_helmet','golden_helmet','chainmail_helmet','leather_helmet'],
  chest: ['netherite_chestplate','diamond_chestplate','iron_chestplate','golden_chestplate','chainmail_chestplate','leather_chestplate'],
  legs:  ['netherite_leggings','diamond_leggings','iron_leggings','golden_leggings','chainmail_leggings','leather_leggings'],
  feet:  ['netherite_boots','diamond_boots','iron_boots','golden_boots','chainmail_boots','leather_boots'],
}
const FOOD_ITEMS = [
  'enchanted_golden_apple','golden_apple','cooked_beef','cooked_porkchop',
  'cooked_mutton','cooked_chicken','bread','apple','carrot','potato',
]

async function equipBest(bot, type) {
  const list = TOOLS[type]
  if (!list) return false
  for (const n of list) {
    const it = bot.inventory.items().find(i => i.name === n)
    if (it) { try { await bot.equip(it, 'hand'); return true } catch(e) {} }
  }
  return false
}
async function equipArmor(bot) {
  const slotMap = { head:'head', chest:'torso', legs:'legs', feet:'feet' }
  for (const [sl, list] of Object.entries(ARMOR_LIST)) {
    for (const n of list) {
      const it = bot.inventory.items().find(i => i.name === n)
      if (it) { try { await bot.equip(it, slotMap[sl]) } catch(e) {}; break }
    }
  }
}
async function eatFood(bot) {
  for (const n of FOOD_ITEMS) {
    const it = bot.inventory.items().find(i => i.name === n)
    if (it) {
      try { await bot.equip(it, 'hand'); await bot.consume(); return true } catch(e) {}
    }
  }
  return false
}
async function equipTotem(bot) {
  const t = bot.inventory.items().find(i => i.name === 'totem_of_undying')
  if (t) { try { await bot.equip(t, 'off-hand') } catch(e) {} }
}

// ─── AFK ENGINE ───────────────────────────────────────────────────────────────
class AfkEngine {
  constructor(bot, cfg) {
    this.bot    = bot
    this.cfg    = cfg
    this.active = false
    this.origin = null
    this._look  = null
    this._guard = null
    this._log   = new Logger('AFK')
  }

  start(origin) {
    if (this.active) return
    if (!this.cfg.enabled) return
    this.active = true
    this.origin = origin || this.bot.entity.position.clone()
    this._log.afk(`Boshlandi X:${Math.floor(this.origin.x)} Y:${Math.floor(this.origin.y)} Z:${Math.floor(this.origin.z)}`)
    this._clearCtrl()
    try { this.bot.pathfinder.setGoal(null) } catch(e) {}
    if (this.cfg.announceAfk) {
      try { this.bot.chat(this.cfg.afkMessage || 'AFK...') } catch(e) {}
    }
    this._guard = setInterval(() => this._checkZone(), this.cfg.returnInterval || 3000)
    if (this.cfg.lookRandom) {
      this._look = setInterval(() => {
        if (!this.active) return
        this.bot.look((Math.random()*Math.PI*2)-Math.PI, (Math.random()*0.6)-0.3, false).catch(()=>{})
      }, this.cfg.lookInterval || 8000)
    }
  }

  stop(announce = true) {
    if (!this.active) return
    this.active = false
    if (this._guard) { clearInterval(this._guard); this._guard = null }
    if (this._look)  { clearInterval(this._look);  this._look  = null }
    this._clearCtrl()
    if (announce && this.cfg.returnMessage) {
      try { this.bot.chat(this.cfg.returnMessage) } catch(e) {}
    }
    this._log.afk('Tugatildi')
  }

  setOrigin(pos) {
    this.origin = pos.clone ? pos.clone() : new Vec3(pos.x, pos.y, pos.z)
    this._log.afk(`Markaz yangilandi: X:${Math.floor(this.origin.x)} Y:${Math.floor(this.origin.y)} Z:${Math.floor(this.origin.z)}`)
  }

  _clearCtrl() {
    ['sprint','sneak','forward','back','left','right','jump'].forEach(k => {
      try { this.bot.setControlState(k, false) } catch(e) {}
    })
  }

  _checkZone() {
    if (!this.active || !this.origin) return
    const dist = this.bot.entity.position.distanceTo(this.origin)
    if (dist > (this.cfg.returnRadius || 5)) {
      this._log.afk(`Zonadan chiqdim (${dist.toFixed(1)}bl), qaytaman`)
      this._clearCtrl()
      try {
        const mv = new Movements(this.bot); mv.allowSprinting = true
        this.bot.pathfinder.setMovements(mv)
        this.bot.pathfinder.setGoal(
          new GoalNear(this.origin.x, this.origin.y, this.origin.z, this.cfg.returnRadius || 3)
        )
        setTimeout(() => {
          if (this.active) {
            try { this.bot.pathfinder.setGoal(null) } catch(e) {}
            this._clearCtrl()
          }
        }, 8000)
      } catch(e) {}
    }
  }
}

// ─── PVP ENGINE ───────────────────────────────────────────────────────────────
const KILL_MSG  = ['Yiqitdim!','GG!','EZ!','Keyingisi?','Too easy!']
const LOW_HP    = ["Can kam! Qochaman.", "Keyin ko'rishaylik!"]
const ANGRY     = ['Voy!','Ogridi!','Kim urdi?!']

class PvPEngine {
  constructor(bot, cfg, onKill, onDeath) {
    this.bot=bot; this.cfg=cfg; this.onKill=onKill; this.onDeath=onDeath
    this.active=false; this.target=null; this.targetName=null
    this.combo=0; this.lastAtk=0; this.strafeDir=1
    this.stats={kills:0,deaths:0,crits:0,comboMax:0}
    this._loop=null; this._strafe=null; this._log=new Logger('PVP')
  }

  getTarget() {
    if (!this.targetName) return this.target
    const pl = this.bot.players[this.targetName]
    if (pl?.entity?.isValid !== false) return pl?.entity || null
    return this.bot.nearestEntity(e =>
      (e.username===this.targetName || e.name===this.targetName) &&
      e.isValid !== false &&
      e.position.distanceTo(this.bot.entity.position) < 50
    )
  }

  async start(name, entity) {
    if (this.active) return
    this.active=true; this.combo=0; this.targetName=name; this.target=entity||null
    this._log.pvp('Hujum: '+name)
    this.bot.chat(name+' ga hujum! ⚔️')
    await equipBest(this.bot, 'sword')
    if (this.cfg.autoTotem) await equipTotem(this.bot)
    if (this.cfg.autoArmor) await equipArmor(this.bot)
    this._loop   = setInterval(() => this._tick(), 80)
    this._strafe = setInterval(() => this._strafeLoop(), this.cfg.strafeInterval)
  }

  stop(reason) {
    this.active = false
    if (this._loop)   { clearInterval(this._loop);   this._loop   = null }
    if (this._strafe) { clearInterval(this._strafe); this._strafe = null }
    this._clr()
    try { this.bot.pathfinder.setGoal(null) } catch(e) {}
    this.targetName = null; this.target = null
    if (reason) this._log.pvp('End: '+reason)
  }

  _clr() {
    ['sprint','sneak','forward','back','left','right','jump'].forEach(k => {
      try { this.bot.setControlState(k, false) } catch(e) {}
    })
  }

  async _tick() {
    if (!this.active) return
    const bot=this.bot; const tgt=this.getTarget()
    if (!tgt || tgt.isValid===false) {
      this.stats.kills++
      this.stats.comboMax = Math.max(this.stats.comboMax, this.combo)
      bot.chat(rnd(KILL_MSG)+' K:'+this.stats.kills)
      this.stop('killed'); if (this.onKill) this.onKill()
      return
    }
    if (bot.health <= this.cfg.fleeHp) {
      bot.chat(rnd(LOW_HP)); this.stop('low hp')
      await this._flee(tgt); if (this.onDeath) this.onDeath()
      return
    }
    if (bot.health <= this.cfg.eatHp) await eatFood(bot)

    const tp   = tgt.position
    const dist = bot.entity.position.distanceTo(tp)
    const now  = Date.now()
    const cd   = this.cfg.attackCooldown

    // Bow kite
    if (dist>this.cfg.bowKiteMin && dist<this.cfg.bowKiteMax && bot.health>14) {
      if (bot.inventory.items().find(i => i.name==='bow')) { await this._bow(tgt); return }
    }
    // Approach
    if (dist > this.cfg.attackRange+0.8) {
      try {
        const mv=new Movements(bot); mv.allowSprinting=true; mv.allowParkour=true
        bot.pathfinder.setMovements(mv)
        bot.pathfinder.setGoal(new GoalNear(tp.x,tp.y,tp.z,this.cfg.critRange), true)
      } catch(e) {}
      return
    }
    try { bot.pathfinder.setGoal(null) } catch(e) {}
    try { await bot.lookAt(tp.offset(0, (tgt.height||1.6)*0.85, 0)) } catch(e) {}
    // Crit
    if (bot.entity.velocity.y<-0.1 && now-this.lastAtk>=cd*0.7) { this._atk(tgt,true); return }
    // W-tap
    if (now-this.lastAtk >= cd-120) {
      bot.setControlState('sprint', false)
      await sleep(this.cfg.wtapDelay)
      bot.setControlState('sprint', true)
    }
    if (now-this.lastAtk >= cd) this._atk(tgt, false)
    // Jump crit setup
    if (dist<=this.cfg.critRange+0.5 && now-this.lastAtk>=cd-200) {
      bot.setControlState('jump', true)
      setTimeout(() => bot.setControlState('jump', false), 70)
    }
  }

  _atk(tgt, isCrit) {
    try {
      this.bot.attack(tgt); this.lastAtk=Date.now(); this.combo++
      if (isCrit) {
        this.stats.crits++
        if (this.combo%3===0) this.bot.chat(`🔥 CRIT x${this.combo}!`)
      }
      this.bot.setControlState('sprint', true)
    } catch(e) {}
  }

  _strafeLoop() {
    if (!this.active) return
    const tgt=this.getTarget(); if (!tgt) return
    if (tgt.position.distanceTo(this.bot.entity.position) > this.cfg.attackRange+4) return
    this.bot.setControlState('left',  this.strafeDir===1)
    this.bot.setControlState('right', this.strafeDir===-1)
    this.bot.setControlState('sprint', true)
    setTimeout(() => {
      try {
        this.bot.setControlState('left',  false)
        this.bot.setControlState('right', false)
      } catch(e) {}
    }, this.cfg.strafeInterval*0.6)
    this.strafeDir *= -1
  }

  async _bow(tgt) {
    await equipBest(this.bot, 'bow')
    const bot=this.bot
    const ang = Math.atan2(
      bot.entity.position.z - tgt.position.z,
      bot.entity.position.x - tgt.position.x
    )
    try {
      const mv=new Movements(bot); mv.allowSprinting=true; bot.pathfinder.setMovements(mv)
      bot.pathfinder.setGoal(new GoalXZ(
        bot.entity.position.x+Math.cos(ang)*3,
        bot.entity.position.z+Math.sin(ang)*3
      ), true)
      await bot.lookAt(tgt.position.offset(0, (tgt.height||1.6)*0.9, 0))
      bot.activateItem()
      setTimeout(async () => {
        try { bot.deactivateItem() } catch(e) {}
        await equipBest(bot, 'sword').catch(() => {})
      }, 900)
    } catch(e) {}
  }

  async _flee(tgt) {
    this._clr()
    try { this.bot.pathfinder.setGoal(null) } catch(e) {}
    const pos = this.bot.entity.position
    const ang  = tgt
      ? Math.atan2(pos.z-tgt.position.z, pos.x-tgt.position.x)
      : Math.random()*Math.PI*2
    try {
      const mv=new Movements(this.bot); mv.allowSprinting=true
      this.bot.pathfinder.setMovements(mv)
      this.bot.pathfinder.setGoal(new GoalXZ(pos.x+Math.cos(ang)*30, pos.z+Math.sin(ang)*30))
      this.bot.setControlState('sprint', true)
    } catch(e) {}
    await eatFood(this.bot)
    await sleep(7000)
    this._clr()
  }
}

// ─── MINING ENGINE ────────────────────────────────────────────────────────────
class MiningEngine {
  constructor(bot, cfg) {
    this.bot=bot; this.cfg=cfg; this.active=false; this.count=0; this._log=new Logger('MINE')
  }
  start() {
    if (this.active) return
    this.active=true; this._log.mine('Started'); this.bot.chat('⛏ Mining!'); this._loop()
  }
  stop() { this.active=false; this._log.mine('Stopped') }
  async _loop() {
    if (!this.active) return
    const ids = this.cfg.targetBlocks
      .map(n => this.bot.registry?.blocksByName?.[n]?.id)
      .filter(Boolean)
    const blk = this.bot.findBlock({ matching:ids, maxDistance:this.cfg.maxDistance, count:1 })
    if (!blk) {
      await this._walk()
      if (this.active) setTimeout(() => this._loop(), 3000)
      return
    }
    try {
      await equipBest(this.bot, 'pickaxe')
      const mv=new Movements(this.bot); mv.allowSprinting=true; this.bot.pathfinder.setMovements(mv)
      await this.bot.pathfinder.goto(new GoalBlock(blk.position.x, blk.position.y, blk.position.z))
      if (!this.bot.canDigBlock(blk)) { if (this.active) setTimeout(()=>this._loop(),500); return }
      await this.bot.dig(blk); this.count++
      this._log.mine(`${blk.name} (${this.count})`)
    } catch(e) { this._log.warn('Dig: '+e.message); await sleep(500) }
    if (this.active) setTimeout(() => this._loop(), 300)
  }
  async _walk() {
    const pos=this.bot.entity.position
    try {
      const mv=new Movements(this.bot); mv.allowSprinting=true; this.bot.pathfinder.setMovements(mv)
      await this.bot.pathfinder.goto(new GoalXZ(pos.x+(Math.random()-.5)*40, pos.z+(Math.random()-.5)*40))
    } catch(e) {}
  }
}

// ─── FARMING ENGINE ───────────────────────────────────────────────────────────
class FarmingEngine {
  constructor(bot, cfg) {
    this.bot=bot; this.cfg=cfg; this.active=false; this.count=0; this._log=new Logger('FARM')
  }
  start() {
    if (this.active) return
    this.active=true; this._log.farm('Started'); this.bot.chat('🌾 Farming!'); this._loop()
  }
  stop() { this.active=false; this._log.farm('Stopped') }
  async _loop() {
    if (!this.active) return
    const ids = this.bot.registry
      ? this.cfg.crops.map(n => this.bot.registry.blocksByName[n]?.id).filter(Boolean)
      : []
    const blk = this.bot.findBlock({
      matching: b => ids.includes(b.type) && b.metadata===7,
      maxDistance: this.cfg.scanRadius, count: 1,
    })
    if (blk) {
      try {
        const mv=new Movements(this.bot); this.bot.pathfinder.setMovements(mv)
        await this.bot.pathfinder.goto(new GoalBlock(blk.position.x, blk.position.y, blk.position.z))
        await this.bot.dig(blk); this.count++
        if (this.cfg.autoReplant) await this._replant(blk)
      } catch(e) { this._log.warn('Farm: '+e.message) }
    } else {
      const pos=this.bot.entity.position
      try {
        const mv=new Movements(this.bot); this.bot.pathfinder.setMovements(mv)
        this.bot.pathfinder.setGoal(new GoalXZ(pos.x+(Math.random()-.5)*30, pos.z+(Math.random()-.5)*30))
      } catch(e) {}
      await sleep(2000)
    }
    if (this.active) setTimeout(() => this._loop(), 1500)
  }
  async _replant(blk) {
    const S = { wheat:'wheat_seeds', carrots:'carrot', potatoes:'potato', beetroots:'beetroot_seeds' }
    const sn = S[blk.name]; if (!sn) return
    const seed = this.bot.inventory.items().find(i => i.name===sn); if (!seed) return
    try {
      await this.bot.equip(seed, 'hand')
      const soil = this.bot.blockAt(blk.position.offset(0,-1,0))
      await this.bot.placeBlock(soil, new Vec3(0,1,0))
    } catch(e) {}
  }
}

// ─── GUARD ENGINE ─────────────────────────────────────────────────────────────
class GuardEngine {
  constructor(bot, cfg, pvp, discord) {
    this.bot=bot; this.cfg=cfg; this.pvp=pvp; this.discord=discord
    this.active=false; this.origin=null; this._t=null
  }
  start(o) {
    this.active=true
    this.origin=o||this.bot.entity.position.clone()
    this._t=setInterval(()=>this._loop(),1000)
  }
  stop() { this.active=false; if(this._t){clearInterval(this._t);this._t=null} }
  _loop() {
    if (!this.active) return
    const MOBS = ['zombie','skeleton','creeper','spider','witch','blaze','enderman','pillager','ravager','phantom']
    const threat = this.bot.nearestEntity(e => {
      if (!e?.position || !e.isValid) return false
      if (!MOBS.includes(e.name)) return false
      return e.position.distanceTo(this.origin) < this.cfg.guardRadius
    })
    if (threat && !this.pvp.active) {
      this.bot.chat(`⚠️ Dushman: ${threat.name}!`)
      if (this.discord) this.discord.sendAlert('Dushman: '+threat.name)
      this.pvp.start(threat.name, threat)
    }
  }
}

// ─── INVENTORY ────────────────────────────────────────────────────────────────
class InventoryManager {
  constructor(bot, cfg) { this.bot=bot; this.cfg=cfg }
  show() {
    const items = this.bot.inventory.items()
    if (!items.length) { this.bot.chat("Inventar bo'sh!"); return }
    this.bot.chat('🎒 '+items.slice(0,10).map(i=>`${i.name.replace(/_/g,' ')}x${i.count}`).join(', '))
  }
  dropTrash() {
    const trash=this.cfg.trashItems||[]; const keep=this.cfg.keepItems||[]; let d=0
    for (const it of this.bot.inventory.items()) {
      if (keep.includes(it.name)) continue
      if (trash.includes(it.name) && it.count>=this.cfg.trashThreshold) {
        this.bot.tossStack(it).catch(()=>{}); d++
      }
    }
    this.bot.chat(`🗑 ${d} stack tashlandi.`)
  }
  async dumpToChest() {
    const ids = ['chest','trapped_chest','barrel']
      .map(n => this.bot.registry?.blocksByName?.[n]?.id).filter(Boolean)
    const chest = this.bot.findBlock({ matching:ids, maxDistance:this.cfg.dumpChestRadius||16 })
    if (!chest) { this.bot.chat('Sandiq topilmadi!'); return }
    try {
      const mv=new Movements(this.bot); this.bot.pathfinder.setMovements(mv)
      await this.bot.pathfinder.goto(new GoalBlock(chest.position.x, chest.position.y, chest.position.z))
      const win = await this.bot.openContainer(chest)
      for (const it of this.bot.inventory.items()) {
        if ((this.cfg.trashItems||[]).includes(it.name)) {
          try { await win.deposit(it.type, null, it.count) } catch(e) {}
        }
      }
      win.close(); this.bot.chat('🎒 Sandiqqa tashlandi!')
    } catch(e) { logger.warn('Chest: '+e.message) }
  }
}

// ─── ANTI-AFK ────────────────────────────────────────────────────────────────
class AntiAFK {
  constructor(bot, cfg) { this.bot=bot; this.cfg=cfg; this._t=null }
  start() {
    if (!this.cfg.enabled) return
    this._t = setInterval(() => this._act(), this.cfg.interval)
  }
  stop() { if(this._t){clearInterval(this._t);this._t=null} }
  _act() {
    const r = Math.random()
    if (r < this.cfg.jumpChance) {
      this.bot.setControlState('jump', true)
      setTimeout(() => this.bot.setControlState('jump', false), 250)
    } else if (r < this.cfg.jumpChance+0.2) {
      this.bot.look(Math.random()*Math.PI*2, 0, false).catch(()=>{})
    }
  }
}

// ─── DISCORD ──────────────────────────────────────────────────────────────────
class DiscordBridge {
  constructor(cfg={}) { this.cfg=cfg; this.client=null; this.channel=null; this.enabled=!!(cfg.token&&cfg.enabled) }
  async connect() {
    if (!this.enabled) { logger.info('Discord disabled'); return }
    try {
      const D = require('discord.js')
      this.client = new D.Client({ intents:[
        D.GatewayIntentBits.Guilds,
        D.GatewayIntentBits.GuildMessages,
        D.GatewayIntentBits.MessageContent,
      ]})
      this.client.once('ready', () => {
        logger.success('Discord: '+this.client.user.tag)
        this.channel = this.client.channels.cache.get(this.cfg.channelId)
      })
      this.client.on('messageCreate', msg => {
        if (msg.author.bot || msg.channelId!==this.cfg.channelId) return
        if (global._botChatHandler) global._botChatHandler(`Discord:${msg.author.username}`, msg.content)
      })
      await this.client.login(this.cfg.token)
    } catch(e) { logger.error('Discord: '+e.message) }
  }
  send(m) { if(this.channel) this.channel.send(m).catch(()=>{}) }
  _embed(t,d,c) {
    if (!this.channel) return
    try {
      const D=require('discord.js'); const e=new D.EmbedBuilder()
      if(t) e.setTitle(t); if(d) e.setDescription(d); if(c) e.setColor(c)
      e.setTimestamp(); this.channel.send({embeds:[e]}).catch(()=>{})
    } catch(e) {}
  }
  sendKill(a,b) { this._embed('⚔️ Kill',`**${a}** → **${b}**`,0x22c55e) }
  sendDeath(p,r){ this._embed('💀 Death',`**${p}** oldi. ${r}`,0xef4444) }
  sendAlert(m)  { this.send('🚨 **Alert:** '+m) }
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
class Dashboard {
  constructor(cfg={}) {
    this.port=cfg.port||3001; this.pass=cfg.password||''
    this.app=express(); this.server=http.createServer(this.app)
    this.io=new Server(this.server)
    this._state={}; this._stats={kills:0,deaths:0,crits:0,blocksMined:0,blocksFarmed:0,uptime:Date.now()}
    this._chat=[]
  }
  async start() {
    this.app.use(express.json())
    this.app.get('/', (req,res) => res.send(getDashHtml()))
    this.app.get('/api/state', (req,res) => res.json({state:this._state,stats:this._stats}))
    this.io.on('connection', socket => {
      socket.emit('state', this._state)
      socket.emit('stats', this._stats)
      socket.emit('logs', Logger.buf())
      socket.emit('chatHistory', this._chat)
      socket.on('cmd', cmd => {
        const trimmed = cmd.trim()
        if (!trimmed) return
        if (trimmed.startsWith('!')) {
          // Buyruq — handler orqali
          if (global._botChatHandler) global._botChatHandler('Dashboard', trimmed)
        } else {
          // Oddiy xabar — bot to'g'ridan chatga yozadi
          if (global._botInstance) {
            try {
              global._botInstance.chat(trimmed)
            } catch(e) {}
          }
        }
      })
    })
    await new Promise((res, rej) => {
      const tryListen = () => {
        this.server.removeAllListeners('error')
        this.server.listen(this.port, () => {
          logger.success(`Dashboard: http://localhost:${this.port}`)
          global._dashboard = this
          res()
        }).once('error', err => {
          if (err.code==='EADDRINUSE') { this.port++; setTimeout(tryListen,100) }
          else rej(err)
        })
      }
      tryListen()
    })
  }
  pushChat(user, msg) {
    const e = { user, msg, ts: new Date().toLocaleTimeString('uz-UZ',{hour12:false}) }
    this._chat.push(e)
    if (this._chat.length>300) this._chat.shift()
    this.io.emit('chat', e)
  }
  setState(s) { this._state={...this._state,...s}; this.io.emit('state',this._state) }
  setStats(s)  { this._stats={...this._stats,...s};  this.io.emit('stats',this._stats) }
}

// ─── DASHBOARD HTML ───────────────────────────────────────────────────────────
function getDashHtml() {
  return `<!DOCTYPE html><html lang="uz"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ultra Bot v6.1</title>
<script src="/socket.io/socket.io.js"></script>
<style>
:root{--bg:#0d0d1a;--card:#111827;--bd:#1e2d4a;--ac:#00d4ff;--red:#ef4444;--gr:#22c55e;--ye:#eab308;--pu:#a855f7;--tx:#e2e8f0;--mu:#64748b}
*{box-sizing:border-box;margin:0;padding:0}body{background:var(--bg);color:var(--tx);font-family:'Segoe UI',sans-serif}
.nav{background:var(--card);border-bottom:1px solid var(--bd);padding:12px 24px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:100}
.logo{color:var(--ac);font-size:18px;font-weight:700}
.dot{width:10px;height:10px;border-radius:50%;background:var(--red);display:inline-block;margin-right:6px;transition:.3s}
.dot.on{background:var(--gr);box-shadow:0 0 8px var(--gr)}
.main{padding:16px;max-width:1400px;margin:auto}
.g4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px}
.g3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:14px}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}
@media(max-width:900px){.g4,.g3{grid-template-columns:1fr 1fr}}
@media(max-width:600px){.g4,.g3,.g2{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:14px;position:relative;overflow:hidden}
.card::before{content:'';position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,var(--ac),var(--pu))}
.lbl{font-size:11px;text-transform:uppercase;color:var(--mu);letter-spacing:.08em;margin-bottom:6px}
.val{font-size:26px;font-weight:700;color:#fff}
.bw{background:#1e293b;border-radius:6px;height:7px;margin-top:7px;overflow:hidden}
.bar{height:100%;border-radius:6px;transition:width .5s}
.mb{display:inline-block;padding:5px 14px;border-radius:20px;font-size:13px;font-weight:700;text-transform:uppercase;border:1px solid}
.m-idle{background:#1e293b;color:var(--mu);border-color:var(--mu)}
.m-patrol{background:#0c4a6e;color:#38bdf8;border-color:#38bdf8}
.m-follow{background:#14532d;color:var(--gr);border-color:var(--gr)}
.m-mine{background:#422006;color:#f97316;border-color:#f97316}
.m-farm{background:#14532d;color:var(--gr);border-color:var(--gr)}
.m-pvp{background:#450a0a;color:var(--red);border-color:var(--red)}
.m-guard{background:#2e1065;color:var(--pu);border-color:var(--pu)}
.m-afk{background:#0f172a;color:#94a3b8;border-color:#94a3b8;animation:pulse 2s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
.btn{background:transparent;border:1px solid var(--bd);color:var(--tx);padding:7px 14px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:500;transition:.15s}
.btn:hover{background:var(--ac);color:#000;border-color:var(--ac)}
.btn.d{border-color:var(--red);color:var(--red)}.btn.d:hover{background:var(--red);color:#fff}
.btn.s{border-color:var(--gr);color:var(--gr)}.btn.s:hover{background:var(--gr);color:#000}
.btn.w{border-color:var(--ye);color:var(--ye)}.btn.w:hover{background:var(--ye);color:#000}
.btn.a{border-color:#94a3b8;color:#94a3b8}.btn.a:hover{background:#94a3b8;color:#000}
.cp{display:flex;flex-wrap:wrap;gap:7px}
.ir{display:flex;gap:8px;margin-top:10px}
.ci{flex:1;background:#1e293b;border:1px solid var(--bd);color:var(--tx);padding:9px 12px;border-radius:8px;font-size:13px;outline:none}
.ci:focus{border-color:var(--ac)}
.lp{background:var(--card);border:1px solid var(--bd);border-radius:12px;overflow:hidden;margin-bottom:14px}
.lh{padding:10px 14px;border-bottom:1px solid var(--bd);display:flex;align-items:center;justify-content:space-between}
.lb{height:240px;overflow-y:auto;padding:6px 0}
.ll{display:flex;gap:10px;align-items:center;padding:3px 14px;font-size:11px;border-bottom:1px solid #0a1628;font-family:monospace}
.ll:hover{background:#1e293b}
.lts{color:var(--mu);min-width:68px}.llv{min-width:52px;font-weight:700}.lpf{color:var(--ac);min-width:56px}.lm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.INFO{color:#38bdf8}.WARN{color:var(--ye)}.ERROR{color:var(--red)}.SUCCESS{color:var(--gr)}.PVP{color:var(--pu)}.MINE{color:#f97316}.FARM{color:var(--gr)}.AFK{color:#94a3b8}
.ig{display:flex;flex-wrap:wrap;gap:5px}
.is{background:#1e293b;border:1px solid var(--bd);border-radius:6px;padding:5px 8px;min-width:72px;display:flex;flex-direction:column;align-items:center}
.in{font-size:10px;color:var(--mu);text-align:center}.ic{font-size:13px;font-weight:700;color:#fff}
.ps{display:flex;gap:16px}.pst{text-align:center}
.pv{font-size:20px;font-weight:700}.pl{font-size:10px;color:var(--mu)}
.px{font-family:monospace;font-size:15px;color:var(--ac)}
.hpb{background:linear-gradient(90deg,#ef4444,#f87171)}
.fdb{background:linear-gradient(90deg,#eab308,#fde047)}
.xpb{background:linear-gradient(90deg,#22c55e,#4ade80)}
.ptg{display:flex;flex-wrap:wrap;gap:5px}
.pt{background:#1e293b;border:1px solid var(--bd);border-radius:20px;padding:3px 10px;font-size:11px;display:flex;align-items:center;gap:5px}
.pd{width:5px;height:5px;border-radius:50%;background:var(--gr)}
.sh{font-size:11px;font-weight:700;text-transform:uppercase;color:var(--mu);margin-bottom:10px;letter-spacing:.08em}
#ti{color:var(--red);font-weight:700;font-size:13px}
select{background:#1e293b;border:1px solid var(--bd);color:var(--tx);padding:3px 7px;border-radius:6px;font-size:11px}
.cw{height:140px;overflow-y:auto;background:#0a1628;border-radius:8px;padding:8px;font-size:12px;font-family:monospace;line-height:1.7}
.cu{color:var(--ac);font-weight:700}.cb{color:var(--ye);font-weight:700}
</style></head><body>
<nav class="nav">
  <div class="logo">⚡ Ultra Bot v6.1</div>
  <div style="display:flex;align-items:center;gap:10px">
    <span class="dot" id="dot"></span>
    <span id="st" style="font-size:12px;color:var(--mu)">Offline</span>
    <span id="up" style="font-size:11px;color:var(--mu)"></span>
  </div>
</nav>
<div class="main">
  <div class="g4">
    <div class="card"><div class="lbl">Mode</div><div id="mb" class="mb m-idle">idle</div><div style="margin-top:5px" id="ti"></div></div>
    <div class="card"><div class="lbl">Can (HP)</div><div class="val" id="hp">20</div><div class="bw"><div class="bar hpb" id="hpb" style="width:100%"></div></div></div>
    <div class="card"><div class="lbl">Ovqat</div><div class="val" id="fd">20</div><div class="bw"><div class="bar fdb" id="fdb" style="width:100%"></div></div></div>
    <div class="card"><div class="lbl">Tajriba</div><div class="val" id="xp">Lvl 0</div><div class="bw"><div class="bar xpb" id="xpb" style="width:0%"></div></div></div>
  </div>
  <div class="g3">
    <div class="card"><div class="sh">📍 Pozitsiya</div><div class="px" id="pos">X: — Y: — Z: —</div><div style="margin-top:6px;font-size:11px;color:var(--mu)" id="dim">overworld</div></div>
    <div class="card">
      <div class="sh">⚔️ PvP</div>
      <div class="ps">
        <div class="pst"><div class="pv" id="sk" style="color:var(--gr)">0</div><div class="pl">Kills</div></div>
        <div class="pst"><div class="pv" id="sd" style="color:var(--red)">0</div><div class="pl">Deaths</div></div>
        <div class="pst"><div class="pv" id="sc" style="color:var(--ye)">0</div><div class="pl">Crits</div></div>
        <div class="pst"><div class="pv" id="sco" style="color:var(--pu)">0</div><div class="pl">Combo</div></div>
      </div>
      <div style="margin-top:6px;font-size:11px">⛏<span id="sm" style="color:#f97316;margin:0 4px">0</span>🌾<span id="sf" style="color:var(--gr)">0</span></div>
    </div>
    <div class="card"><div class="sh">👥 O'yinchilar</div><div class="ptg" id="pl"><span style="color:var(--mu)">—</span></div></div>
  </div>
  <div class="g2">
    <div class="card">
      <div class="sh">🎮 Boshqaruv</div>
      <div class="cp">
        <button class="btn a" onclick="c('!afk')">😴 AFK</button>
        <button class="btn" onclick="c('!afkpos')">📍 AFK Pos</button>
        <button class="btn w" onclick="c('!stop')">⏹ Stop</button>
        <button class="btn" onclick="c('!patrol')">🗺 Patrol</button>
        <button class="btn" onclick="c('!mine')">⛏ Mine</button>
        <button class="btn" onclick="c('!farm')">🌾 Farm</button>
        <button class="btn" onclick="c('!guard')">🛡 Guard</button>
        <button class="btn" onclick="c('!inv')">🎒 Inv</button>
        <button class="btn" onclick="c('!sort')">🗑 Sort</button>
        <button class="btn" onclick="c('!eat')">🍞 Ye</button>
        <button class="btn" onclick="c('!armor')">🛡 Armor</button>
        <button class="btn s" onclick="c('!stats')">📊 Stats</button>
        <button class="btn" onclick="c('!health')">❤️ HP</button>
      </div>
      <div class="ir">
        <input id="ci" class="ci" placeholder="!pvp [ism] | !setname [ism] | xabar yoki buyruq..." />
        <button class="btn s" onclick="send()">▶</button>
      </div>
    </div>
    <div class="card"><div class="sh">🎒 Inventar</div><div class="ig" id="ig"><span style="color:var(--mu)">Bo'sh</span></div></div>
  </div>
  <div class="card" style="margin-bottom:14px">
    <div class="sh">💬 Chat</div>
    <div class="cw" id="chat"></div>
  </div>
  <div class="lp">
    <div class="lh">
      <span class="sh" style="margin:0">📋 Log</span>
      <div style="display:flex;gap:6px">
        <select id="lf">
          <option value="">Barchasi</option>
          <option value="AFK">AFK</option><option value="INFO">INFO</option>
          <option value="PVP">PVP</option><option value="MINE">MINE</option>
          <option value="ERROR">ERROR</option>
        </select>
        <button class="btn" style="padding:3px 8px;font-size:11px" onclick="logs=[];rL()">Tozala</button>
      </div>
    </div>
    <div class="lb" id="lb"></div>
  </div>
</div>
<script>
const s=io();let logs=[],chat=[],uptS=null,botN=null
s.on('connect',()=>on(true));s.on('disconnect',()=>on(false))
s.on('state',st=>{
  if(!st)return;if(st.username)botN=st.username
  const hp=Math.round(st.health||0),fd=Math.round(st.food||0)
  g('hp').textContent=hp;g('hpb').style.width=(hp/20*100)+'%'
  g('fd').textContent=fd;g('fdb').style.width=(fd/20*100)+'%'
  g('xp').textContent='Lvl '+(st.expLevel||0)
  g('xpb').style.width=Math.round((st.exp||0)*100)+'%'
  const m=st.mode||'idle',b=g('mb');b.textContent=m;b.className='mb m-'+m
  g('ti').textContent=st.pvpTarget?'🎯 '+st.pvpTarget:(st.followTarget?'👁 '+st.followTarget:(st.afkOrigin?'😴 AFK':''))
  if(st.pos)g('pos').textContent='X: '+st.pos.x+'  Y: '+st.pos.y+'  Z: '+st.pos.z
  if(st.dimension)g('dim').textContent=st.dimension
  const ig=g('ig')
  if(st.inventory&&st.inventory.length){ig.innerHTML=st.inventory.map(i=>'<div class="is"><div class="ic">'+i.count+'</div><div class="in">'+i.name.replace(/_/g,' ')+'</div></div>').join('')}
  else ig.innerHTML='<span style="color:var(--mu)">Bo\'sh</span>'
  if(st.players){
    const pl=g('pl'),names=Object.keys(st.players).filter(n=>n!==st.username)
    pl.innerHTML=names.length?names.map(n=>'<div class="pt"><span class="pd"></span>'+n+'</div>').join(''):'<span style="color:var(--mu)">Hech kim</span>'
  }
})
s.on('stats',st=>{
  if(!st)return
  g('sk').textContent=st.kills||0;g('sd').textContent=st.deaths||0
  g('sc').textContent=st.crits||0;g('sco').textContent=st.combo||0
  g('sm').textContent=st.blocksMined||0;g('sf').textContent=st.blocksFarmed||0
  if(st.uptime&&!uptS)uptS=st.uptime;on(true)
})
s.on('log',e=>{logs.unshift(e);if(logs.length>300)logs.pop();rL()})
s.on('logs',e=>{logs=e;rL()})
s.on('chatHistory',h=>{chat=h.slice();rC()})
s.on('chat',e=>{chat.push(e);if(chat.length>200)chat.shift();rC()})
function g(id){return document.getElementById(id)}
function rL(){
  const f=g('lf').value,fl=f?logs.filter(l=>l.level===f):logs
  g('lb').innerHTML=fl.slice(0,100).map(l=>'<div class="ll"><span class="lts">'+l.ts+'</span><span class="llv '+l.level+'">'+l.level+'</span><span class="lpf">'+l.prefix+'</span><span class="lm">'+l.msg+'</span></div>').join('')
}
function rC(){
  const ch=g('chat')
  ch.innerHTML=chat.map(e=>{
    const isBot=botN&&e.user===botN
    const u=isBot?'<span class="cb">BOT</span>':'<span class="cu">'+e.user+'</span>'
    return '<div>['+e.ts+'] '+u+': '+e.msg+'</div>'
  }).join('')
  ch.scrollTop=ch.scrollHeight
}
g('lf').addEventListener('change',rL)
function on(v){
  g('dot').className='dot'+(v?' on':'')
  g('st').textContent=v?'Online':'Offline'
  g('st').style.color=v?'#22c55e':'#ef4444'
}
function c(cmd){s.emit('cmd',cmd)}
function send(){const b=g('ci');const v=b.value.trim();if(!v)return;s.emit('cmd',v);b.value=''}
g('ci').addEventListener('keydown',e=>{if(e.key==='Enter')send()})
setInterval(()=>{
  if(!uptS)return
  const d=Math.floor((Date.now()-uptS)/1000)
  g('up').textContent='Uptime: '+Math.floor(d/3600)+'h '+Math.floor((d%3600)/60)+'m '+d%60+'s'
},1000)
</script></body></html>`
}

// ─── CHAT HANDLER ─────────────────────────────────────────────────────────────
function buildChatHandler(bot, ctx) {
  const { pvp, mining, farming, guard, inventory, afkEng, discord, dashboard, config, setState, getState } = ctx

  return function onChat(username, message) {
    if (username === bot.username) return
    const args    = message.trim().split(/\s+/)
    const cmd     = args[0]
    const owners  = config.get('owners') || []
    const isOwner = owners.includes(username) || username === 'Dashboard'

    if (discord) discord.send(`💬 **${username}**: ${message}`)
    if (dashboard) dashboard.pushChat(username, message)

    // AFK modida — faqat bot nomiga/savol bo'lsa javob
    if (getState().mode === 'afk' && !cmd.startsWith('!')) {
      if (config.get('npc').enabled) {
        const reply = smartReply(bot, message, username)
        if (reply) {
          const [mn, mx] = config.get('npc').replyDelay || [800, 2500]
          setTimeout(() => { try { bot.chat(reply) } catch(e) {} }, mn + Math.random()*(mx-mn))
        }
      }
      return
    }

    switch(cmd) {
      case '!help': case '!yodam':
        bot.chat('!afk !stop !patrol !pvp[ism] !mine !farm !guard !kel !inv !sort !chest !health !pos !eat !armor !stats !setname[ism]')
        break
      case '!health': case '!hp':
        bot.chat(`❤️ ${Math.round(bot.health)}/20 🍔${Math.round(bot.food)}/20 Lvl${bot.experience?.level||0}`)
        break
      case '!pos': case '!qayerda': {
        const p = bot.entity.position
        bot.chat(`📍 X:${Math.floor(p.x)} Y:${Math.floor(p.y)} Z:${Math.floor(p.z)}`)
        break
      }
      case '!inv': inventory.show(); break
      case '!stats':
        bot.chat(`📊 K:${pvp.stats.kills} D:${pvp.stats.deaths} Crit:${pvp.stats.crits} ⛏${mining.count} 🌾${farming.count}`)
        break
      case '!players':
        bot.chat('Oyinchilar: '+(Object.keys(bot.players).join(', ')||'hech kim'))
        break

      case '!afk':
        pvp.stop(); mining.stop(); farming.stop(); guard.stop()
        setState({ mode:'afk', afkOrigin:bot.entity.position })
        afkEng.start()
        break
      case '!afkpos':
        afkEng.setOrigin(bot.entity.position)
        bot.chat(`📍 AFK markaz: X:${Math.floor(bot.entity.position.x)} Y:${Math.floor(bot.entity.position.y)} Z:${Math.floor(bot.entity.position.z)}`)
        break

      case '!kel': case '!follow': {
        const t = args[1] || username
        afkEng.stop(false); setState({ mode:'follow', followTarget:t })
        bot.chat(`👁 ${t} kuzatyapman!`)
        break
      }
      case '!patrol': case '!ket':
        mining.stop(); farming.stop(); guard.stop(); pvp.stop(); afkEng.stop(false)
        setState({ mode:'patrol', followTarget:null, pvpTarget:null })
        bot.chat('🗺 Patrol!')
        break
      case '!stop': case '!toxta':
        mining.stop(); farming.stop(); guard.stop(); pvp.stop('manual'); afkEng.stop(false)
        setState({ mode:'idle' })
        try { bot.pathfinder.setGoal(null) } catch(e) {}
        bot.chat('⏹ Toxtadim.')
        break
      case '!jump':
        bot.setControlState('jump', true)
        setTimeout(() => bot.setControlState('jump', false), 350)
        break
      case '!spin': {
        let a=0
        const sp = setInterval(() => { bot.look(a,0,true); a+=0.35; if(a>Math.PI*2)clearInterval(sp) }, 60)
        break
      }
      case '!eat': eatFood(bot).then(ok => { if(!ok) bot.chat("Yegulik yo'q!") }); break
      case '!armor': equipArmor(bot).then(() => bot.chat('🛡 Zirh kiyildi!')); break
      case '!come': {
        const pl = bot.players[username]
        if (pl?.entity) { afkEng.stop(false); setState({mode:'follow',followTarget:username}); bot.chat('Ketyapman!') }
        else bot.chat("Seni ko'rmayapman!")
        break
      }
      case '!pvp': {
        const t = args[1]; if(!t){bot.chat('!pvp [ism]');break}
        afkEng.stop(false); mining.stop(); farming.stop(); guard.stop()
        setState({mode:'pvp',pvpTarget:t}); pvp.start(t, null)
        break
      }
      case '!mine':
        pvp.stop(); farming.stop(); guard.stop(); afkEng.stop(false)
        setState({mode:'mine'}); mining.start()
        break
      case '!farm':
        pvp.stop(); mining.stop(); guard.stop(); afkEng.stop(false)
        setState({mode:'farm'}); farming.start()
        break
      case '!guard':
        pvp.stop(); mining.stop(); farming.stop(); afkEng.stop(false)
        setState({mode:'guard'}); guard.start(); bot.chat('🛡 Guard mode!')
        break
      case '!sort': inventory.dropTrash(); break
      case '!chest': inventory.dumpToChest(); break

      case '!setname':
        if (!isOwner) { bot.chat('Faqat egasi!'); break }
        if (!args[1]) { bot.chat('!setname [ism]'); break }
        config.set('bot', 'username', args[1])
        bot.chat(`Ism: ${args[1]} — qayta ulanganda kuchga kiradi.`)
        break
      case '!config':
        if (!isOwner) { bot.chat('Faqat egasi!'); break }
        if (args[1] && args[2] && args[3]) {
          config.set(args[1], args[2], isNaN(args[3]) ? args[3] : +args[3])
          bot.chat(`${args[1]}.${args[2]} = ${args[3]}`)
        } else { bot.chat('!config [section] [key] [value]') }
        break

      default:
        // Normal rejimda ham faqat bot nomiga/savol bo'lsa javob
        if (!cmd.startsWith('!') && config.get('npc').enabled) {
          const reply = smartReply(bot, message, username)
          if (reply) {
            const [mn, mx] = config.get('npc').replyDelay || [800, 2500]
            setTimeout(() => { try { bot.chat(reply) } catch(e) {} }, mn + Math.random()*(mx-mn))
          }
        }
    }
  }
}

// ─── BOT ─────────────────────────────────────────────────────────────────────
function createBot({ config, dashboard, discord }) {
  let bot, rc = 0
  let pvp, mine, farm, guard, inv, anti, afkEng

  const state = {
    mode:'idle', followTarget:null, pvpTarget:null, afkOrigin:null,
    health:20, food:20, pos:{x:0,y:0,z:0}, inventory:[], players:{},
    exp:0, expLevel:0, dimension:'overworld',
  }
  const setState = p => { Object.assign(state, p); if(dashboard) dashboard.setState(state) }
  const getState = () => state

  function spawn() {
    const bc = config.get('bot')
    logger.info(`Ulanmoqda: ${bc.host}:${bc.port} (${bc.username})`)
    bot = mineflayer.createBot({
      host:bc.host, port:bc.port, username:bc.username,
      version:bc.version||undefined, auth:bc.auth||'offline',
    })
    bot.loadPlugin(pathfinder)
    global._botInstance = bot

    pvp = new PvPEngine(bot, config.get('pvp'),
      () => {
        if(dashboard) dashboard.setStats({kills:pvp.stats.kills,crits:pvp.stats.crits,deaths:pvp.stats.deaths})
        if(discord)   discord.sendKill(bot.username, pvp.targetName||'?')
        setState({ mode:'patrol', pvpTarget:null })
        // PvP tugagach AFK ga qaytish
        if (config.get('afk').enabled) {
          setTimeout(() => {
            if (getState().mode==='patrol') { afkEng.start(); setState({mode:'afk'}) }
          }, 5000)
        }
      },
      () => {
        pvp.stats.deaths++
        if(discord) discord.sendDeath(bot.username, 'HP kam')
        setState({ mode:'idle', pvpTarget:null })
      }
    )
    mine   = new MiningEngine(bot, config.get('mining'))
    farm   = new FarmingEngine(bot, config.get('farming'))
    guard  = new GuardEngine(bot, config.get('guard'), pvp, discord)
    inv    = new InventoryManager(bot, config.get('inventory'))
    anti   = new AntiAFK(bot, config.get('antiAfk'))
    afkEng = new AfkEngine(bot, config.get('afk'))

    const handler = buildChatHandler(bot, {
      pvp, mining:mine, farming:farm, guard, inventory:inv, afkEng,
      discord, dashboard, config, setState, getState,
    })
    global._botChatHandler = handler
    bot.on('chat', handler)

    // Bot o'z chat xabarlarini dashboard ga yuborish
    if (dashboard) {
      bot.once('spawn', () => {
        const orig = bot.chat.bind(bot)
        bot.chat = (...a) => {
          orig(...a)
          try { dashboard.pushChat(bot.username, a[0]) } catch(e) {}
        }
      })
    }

    bot.once('spawn', async () => {
      rc = 0; logger.success('Spawn!')
      bot.chat('Keldim! (!help)')
      await equipArmor(bot).catch(() => {})
      await equipBest(bot, 'sword').catch(() => {})
      anti.start()

      if (config.get('afk').enabled) {
        setState({ mode:'afk', afkOrigin:bot.entity.position })
        afkEng.start()
      } else {
        setState({ mode:'patrol' })
      }

      // Patrol loop
      setInterval(() => {
        if (getState().mode !== 'patrol') return
        const pos = bot.entity.position
        try {
          const mv=new Movements(bot); mv.allowSprinting=true; bot.pathfinder.setMovements(mv)
          bot.pathfinder.setGoal(new GoalXZ(pos.x+(Math.random()-.5)*30, pos.z+(Math.random()-.5)*30))
        } catch(e) {}
      }, 10000)

      // Follow loop
      setInterval(() => {
        if (getState().mode !== 'follow') return
        const tgt = bot.players[getState().followTarget]
        if (!tgt?.entity) return
        try {
          const mv=new Movements(bot); bot.pathfinder.setMovements(mv)
          bot.pathfinder.setGoal(new GoalFollow(tgt.entity, 3), true)
        } catch(e) {}
      }, 200)

      // State sync loop
      setInterval(() => {
        if (!bot) return
        setState({
          health:bot.health, food:bot.food,
          exp:bot.experience?.progress||0, expLevel:bot.experience?.level||0,
          pos:{
            x:Math.floor(bot.entity.position.x),
            y:Math.floor(bot.entity.position.y),
            z:Math.floor(bot.entity.position.z),
          },
          players:bot.players, username:bot.username,
          inventory:bot.inventory.items().map(i=>({name:i.name,count:i.count})),
          pvpTarget:pvp.targetName, followTarget:getState().followTarget,
          mode:getState().mode, afkOrigin:afkEng.origin,
        })
        if (dashboard) dashboard.setStats({
          kills:pvp.stats.kills, deaths:pvp.stats.deaths,
          crits:pvp.stats.crits, combo:pvp.combo,
          blocksMined:mine.count, blocksFarmed:farm.count,
        })
      }, 1000)
    })

    bot.on('health', () => {
      setState({ health:bot.health, food:bot.food })
      if (bot.health<6 && getState().mode==='pvp') { pvp.stop('health crit'); setState({mode:'idle'}) }
      if (bot.food<14) eatFood(bot).catch(() => {})
    })

    bot.on('entityHurt', async entity => {
      if (entity !== bot.entity) return
      try { bot.chat(rnd(ANGRY)) } catch(e) {}
      if (!pvp.active) {
        const att = bot.nearestEntity(e =>
          e !== bot.entity && e.isValid!==false &&
          e.position.distanceTo(bot.entity.position) < 10 &&
          (e.type==='player' || e.type==='mob')
        )
        if (att) {
          const name = att.username || att.name || 'unknown'
          afkEng.stop(false)
          await equipBest(bot, 'sword').catch(() => {})
          pvp.start(name, att); setState({mode:'pvp', pvpTarget:name})
        }
      }
    })

    bot.on('death', () => {
      logger.warn("Bot o'ldi!")
      pvp.stats.deaths++
      pvp.stop('death'); mine.stop(); farm.stop(); guard.stop(); anti.stop(); afkEng.stop(false)
      setState({mode:'idle'})
      if (discord) discord.sendDeath(bot.username, "oldi")
    })

    bot.on('entityDead', entity => {
      if (!pvp.active) return
      const tgt = pvp.getTarget()
      if (tgt && entity===tgt) {
        pvp.stats.kills++
        bot.chat(rnd(KILL_MSG)+' K:'+pvp.stats.kills)
        pvp.stop('target dead'); setState({mode:'patrol', pvpTarget:null})
      }
    })

    const pc = config.get('pvp')
    if (pc.killAura) {
      setInterval(() => {
        if (pvp.active) return
        const n = bot.nearestEntity(e =>
          e!==bot.entity && e.isValid!==false && e.type==='mob' &&
          e.position.distanceTo(bot.entity.position) < pc.killAuraRange
        )
        if (n) { afkEng.stop(false); pvp.start(n.name||'mob', n); setState({mode:'pvp', pvpTarget:n.name||'mob'}) }
      }, 800)
    }

    function reconnect(reason) {
      const c = config.get('bot')
      if (!c.reconnect || rc>=c.maxReconnects) return
      rc++
      const delay = Math.min(c.reconnectDelay*rc, 60000)
      logger.warn(`Qayta ulanish ${delay/1000}s (${rc}): ${reason}`)
      if (discord) discord.sendAlert(`Offline! ${delay/1000}s... (${reason})`)
      setTimeout(spawn, delay)
    }
    bot.on('kicked', r => { logger.warn('Kicked: '+r); anti.stop(); afkEng.stop(false); reconnect('kicked') })
    bot.on('error',  e => logger.error('Error: '+e.message))
    bot.on('end',    () => { logger.warn('Disconnected'); anti.stop(); afkEng.stop(false); reconnect('disconnected') })
  }

  spawn()
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
async function main() {
  const config = new ConfigManager(path.join(process.cwd(), 'config.json'))
  const dash   = new Dashboard(config.get('dashboard'))
  const disc   = new DiscordBridge(config.get('discord'))

  await dash.start()
  await disc.connect()
  createBot({ config, dashboard:dash, discord:disc })

  logger.success('Ultra Bot v6.1 ishga tushdi!')
  logger.info(`Bot: ${config.get('bot').username} | ${config.get('bot').host}:${config.get('bot').port}`)
  logger.info(`Dashboard (local): http://localhost:${config.get('dashboard').port}`)

  // Public URL (localtunnel orqali)
  try {
    const localtunnel = require('localtunnel')
    const tunnel = await localtunnel({ port: config.get('dashboard').port })
    logger.success(`Dashboard (public): ${tunnel.url}`)
    console.log('\n' + '='.repeat(60))
    console.log(`  🌐 PUBLIC URL: ${tunnel.url}`)
    console.log('='.repeat(60) + '\n')
    tunnel.on('close', () => logger.warn('Tunnel yopildi. Qayta ishga tushiring.'))
    tunnel.on('error', e => logger.warn('Tunnel xato: ' + e.message))
  } catch(e) {
    logger.warn('localtunnel ishlamadi: ' + e.message)
    logger.info('Qo\'lda: npm install localtunnel')
  }
}

main().catch(e => {
  logger.error('Fatal: '+e.message)
  console.error(e.stack)
  process.exit(1)
})