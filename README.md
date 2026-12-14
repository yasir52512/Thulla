# 🂡 Bhabhi Thulla — AI Bots ke saath

Proper Bhabhi Thulla card game, **3 / 4 / 5 players** (tum + 2–4 AI bots).
Bots sirf random card nahi phenkte — har bot ka apna trained AI model aur
apni memory hai: discard hue cards, kis ke paas kaun sa suit nahi hai (void),
kis ne kaun se cards uthaye, aur kis ne use thulla de kar phasaya tha (badla) —
sab yaad rakhta hai, aur dusron ko phansane wali chaalain chalta hai.

## Khelna kaise hai

- `index.html` browser me kholo (ya GitHub Pages link), players select karo,
  **Game Start** dabao — **5 second ka countdown timer** chale ga, phir game shuru.
- Hukum ka Ikka (A♠) wala pehle chalta hai. Jo suit lead ho, wahi follow karo.
- Suit na ho to koi aur card = **THULLA**! Led suit ka sab se bara card wala
  saaray cards utha leta hai.
- Sab follow kar lein to chaal **SAAF**. Cards khatam = safe.
  Aakhir me cards reh gaye to tum **BHABHI** 😄
- Premium full-screen casino table layout — koi side panel/log nahi, sirf game.
- Thulla Club style layout: neon signs, laal trapezoid table, bare avatar aur cards. Bots bolte nahi — sirf halki card ki awaz hai.

## Doston ke saath khelo (Private Room)

- **Private Room banao**: naam + total players (3/4/5) select karo, **6-digit code**
  mile ga. Code doston ko share karo.
- **Code se Join karo**: dost site khol kar naam + code likhe, tumhari lobby me aa jaye ga.
- Host jab chahe **Game Start** dabaye — jo seats khali hain, wahan trained AI
  bots baith jayein ge (masalan 4 wali game me host + 1 dost = baaki 2 bots).
- Room banane wale ka browser host banta hai; dost MQTT connection servers
  (5 public brokers, ek fail ho to baaki chalte hain) ke zariye judte hain,
  koi alag server nahi chahiye. Messages encrypted hain, har dost ko sirf
  usi ke cards dikhte hain.
- Dost disconnect ho jaye to us ki seat bot sambhal leta hai; host chala jaye
  to game khatam ho jati hai.

## Bots: Ustad, Chacha, Bhaijan, Don

| Bot | Style |
|---|---|
| Ustad | Trapper — chota lead karke beech wale ko phansata hai |
| Chacha | Safe / Hoshiyar — thulla ke risk se bachta hai, bara card daba ke rakhta hai |
| Bhaijan | Badla lene wala — jis ne phasaya, use wapas phansata hai |
| Don | Card counter — cards gin ke, kam ghalti ke saath khelta hai |

## AI model trained kaise hua

Har bot har legal card ke liye features nikalta hai (rank, suit ki lambai,
thulla ka risk, aage wala void hai ya nahi, trap ka chance, picker ke cards
kitne kam hain, badla, waghera) aur **trained weights** se score deta hai.
Weights haath se guess nahi kiye gaye:

- `train_ai.js` me bots **self-play** karte hain — hazaron games bots vs bots.
- Evolutionary algorithm: jo weights sab se kam Bhabhi bante hain, wahi
  agli generation me mutate ho kar aage barhte hain (kul 48 generations,
  do training rounds me).
- Result (1500 test games, 3/4/5 players): **trained bot sirf 10.3% dafa
  Bhabhi bana** baseline bots ke khilaf, jabke baseline bot trained bots ke
  khilaf **47.1%** dafa Bhabhi bana.
- Pakki tactical chaalain (aakhri banda bara card saaf phenke, thulla me sab
  se bara card, void pakka ho to neeche raho, agle void wale ki suit lead na
  karo) model ke saath lagi hain taake bot kabhi bewakoofi wali chaal na chale.
- Dobara train karna ho: `node train_ai.js --write`

Bot tumhare cards **nahi** dekh sakta — sirf apne cards aur public
information (phenke gaye cards, thullay, uthaye gaye cards) use karta hai,
bilkul asli banday ki tarah nazar rakhta hai.

## Files

| File | Kaam |
|---|---|
| `index.html` | Poori game (UI + engine + AI, single file — GitHub Pages ready) |
| `engine.js` | Rules engine (pure logic, browser + Node dono me chalta hai) |
| `ai.js` | Bot memory, personalities, trained weights |
| `train_ai.js` | Self-play training (`node train_ai.js --write`) |

## GitHub Pages par link banana

1. GitHub par new repository banao (masalan `bhabhi-thulla`).
2. Is folder ki files repo me upload / push karo.
3. Repo **Settings → Pages → Branch: `main`, folder: `/ (root)`** → Save.
4. Thodi dair me link mil jaye ga: `https://<username>.github.io/bhabhi-thulla/`
