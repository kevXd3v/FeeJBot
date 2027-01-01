# คู่มือติดตั้ง FeeJ (Rakazo Fork `v0.49.0`) บนเครื่องใหม่ Ubuntu 24.04 LTS — `INSTALL_FEEJ.md`

อัปเดต: 1 มกราคม 2027 · แหล่งซอร์สหลัก: `https://github.com/kevXd3v/FeeJBot.git` (ฐาน Rakazo `v0.49.0`, commit สด `5c32785c18a79c70c32a3533398de2de8a156cab` / tag `feej-v0.49.0-5c32785c1`) · รองรับทั้ง **ติดตั้งเครื่องใหม่เอี่ยม** และ **ย้ายข้อมูลจากเครื่อง `main` เดิม (`bot.feejay.tech`)**

> **กฎความปลอดภัยก่อนลงมือ (ห้ามละเมิด):**
> 1. **Build แยกเครื่องจากเครื่อง Production เสมอ:** สร้าง Docker Image (`rakazo/app` และ `rakazo/computer`) บนเครื่อง Build/Worker แยก แล้วส่งเฉพาะไฟล์ `.tar.zst` + `SHA256SUMS` + `IMAGE_IDS` เข้าเครื่อง Production ปลายทาง ห้ามรัน `pnpm install` หรือ `docker build` บนเครื่องที่เปิดรับลูกค้าสดอยู่
> 2. **ห้ามแตะไฟล์สำรอง S3 ขนาด ~600 GB จาก instance ที่เสียหาย** และ **ห้ามเชื่อมเครื่องเก่า `139.177.187.170`**
> 3. **ห้าม commit หรือพิมพ์ไฟล์ `.env`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `SANDBOX_SUPERVISOR_TOKEN` หรือ API Key ออกแชท/log**
> 4. **ถ้าจะย้ายข้อมูลจากเครื่อง `main` เดิม ห้ามสุ่ม `ENCRYPTION_KEY` ใหม่ทับ!** ต้องใช้ `ENCRYPTION_KEY` เดิมจากเครื่อง `main` มิฉะนั้นจะถอดรหัสข้อมูลบอทและ API key ในฐานข้อมูลเดิมไม่ได้
> 5. **ห้ามเปิด `worker` และ `api` เขียนฐานข้อมูลเดียวกันพร้อมกันข้ามเครื่อง** — ถ้าย้ายจาก `main` เดิม ต้องหยุดตัวเขียนบน `main` เดิมให้สนิทก่อนเปิดเครื่องใหม่

---

## สารบัญขั้นตอนทั้งหมด

| ส่วน | หัวข้อ | รันบนเครื่องไหน | เป้าหมาย |
|---:|---|---|---|
| **0** | ภาพรวมสถาปัตยกรรม FeeJ `v0.49.0` & ข้อกำหนดเบื้องต้น | อ่านก่อนทำ | เข้าใจ 7 บริการ, 4 วงเครือข่าย, 7 Volumes และ RLS |
| **1** | โฟลเดอร์, สิทธิ์ `chmod`/`chown`, Docker Networks & Volumes (พร้อม Compose Labels) | เครื่องใหม่ (Production) | เตรียมโครงสร้างให้ตรง `docker compose -p compose` 100% |
| **2** | ตั้งค่า GitHub Access (`gh` หรือ Deploy Key SSH) และ `git clone` ซอร์สล่าสุด | เครื่อง Build & เครื่องใหม่ | ดึงโค้ดล่าสุดจาก `kevXd3v/FeeJBot.git` |
| **3** | Build อิมเมจ `rakazo/app` + `rakazo/computer` (โหมดปกติ & โหมดประหยัดดิสก์) + โหลดลงเครื่องใหม่ | เครื่อง Build → เครื่องใหม่ | ได้อิมเมจตรง `IMAGE_IDS` และผ่าน `check-native-addons.sh` |
| **4** | สร้าง `.env` (`openssl rand`), Overlay (`compose.local.yml`, `compose.feej-live.yml`), Brand Icons 10 ไฟล์ & `Caddyfile.cloudflare` | เครื่องใหม่ | คอนฟิกครบ ปลอดภัย กันบั๊ก `EISDIR favicon.ico` |
| **5** | ล็อก Egress ตู้คอมพิวเตอร์บอท (`restrict-computer-egress.sh`) & `default-address-pools` | เครื่องใหม่ (`sudo`) | กันบอทยิง SSRF เข้า LAN/Metadata และกัน Docker IP เต็ม |
| **6** | เปิดระบบครั้งแรก (เครื่องใหม่เอี่ยม): `postgres` → `data-init` → `migrate` x2 → เปิดบริการครบ + Cloudflare DNS | เครื่องใหม่ | เปิดใช้งานจริงและล็อก `SIGNUPS_ENABLED=false` |
| **7** | ย้ายข้อมูล FeeJ เดิมจากเครื่อง `main` (`bot.feejay.tech`) มาเครื่องใหม่แบบครบ 100% | เครื่องใหม่ ← `main` เดิม | ย้าย `.env`, Brand/Theme, `compose_appdata`, DB PG 18 |
| **8** | อัปเดตรุ่นถัดไปแบบ Zero-Downtime Rolling Release (`release-feej.sh`) & Rollback (`back`) | เครื่องใหม่ | สลับรุ่นแบบไม่ตัดแชทค้าง (`SIGUSR2`/`SIGTERM`) |
| **9** | สคริปต์ตรวจความเรียบร้อยทั้งหมดคำสั่งเดียว (`/home/sx/rakazo/check-feej-install.sh`) | เครื่องใหม่ | ตรวจครบทุกจุด `[PASS]`/`[FAIL]` |
| **10** | กรณีผิดพลาดทั้งหมด & คำสั่งแก้ปัญหา/กู้คืน (Troubleshooting) | เครื่องใหม่ | แก้บั๊กจริงทุกเคสที่พบบน Ubuntu 24.04 + Docker |

---

## ส่วนที่ 0: ภาพรวมสถาปัตยกรรม FeeJ `v0.49.0` & ข้อกำหนดเบื้องต้น

### 0.1 โครงสร้างบริการใน Stack (`-p compose`)
FeeJ รันด้วย Docker Compose ชื่อโปรเจกต์ `compose` (`docker-compose.prod.yml` + `docker-compose.prod.docker.yml` + `compose.local.yml` + `compose.feej-live.yml`) ประกอบด้วย:
1. **`postgres` (`postgres:18`)**: ฐานข้อมูลหลัก (Volumes: `compose_postgres` + `compose_pgdata`) แยก 2 บัญชี DB:
   - `rakazo` (Owner role ใช้รัน Prisma/Graphile migration เท่านั้น)
   - `rakazo_app` (Runtime role ไม่มีสิทธิ์แก้ schema และบังคับ Row-Level Security ถูกสร้างอัตโนมัติโดยบริการ `migrate`)
2. **`data-init` (`busybox:1`)**: ปรับเจ้าของไฟล์ใน Volume `compose_appdata` (`/data`) ให้เป็น `1000:1000` (`sx:sx`)
3. **`migrate` (`rakazo/app`)**: รัน Prisma `533` migrations + Graphile Worker queue schema + สร้าง/ซิงก์รหัสผ่านของ `rakazo_app`
4. **`supervisor` (`rakazo/app`, พอร์ตภายใน `7091`)**: ถือ `/var/run/docker.sock` เพื่อเปิด/ปิดตู้คอมพิวเตอร์ sandbox (`rakazo/computer`) แยกเครือข่ายต่อบอท/ทีม ไม่เปิดพอร์ตออกเน็ต
5. **`api` (`rakazo/app`, พอร์ตภายใน `3100`)**: API หลัก รองรับ graceful drain ด้วยสัญญาณ `SIGUSR2` (รอแชทที่กำลังสตรีมจบก่อนปิดตัว)
6. **`worker` (`rakazo/app`)**: ตัวรันงานเบื้องหลัง Graphile Worker ต้องเปิด `RUN_DRAIN_ENABLED=true` เพื่อรับสัญญาณ `SIGTERM` แล้วทำงานค้างให้จบโดยไม่รันซ้ำ
7. **`web` (`rakazo/app`, พอร์ตภายใน `5173`)**: หน้าเว็บ UI และ proxy หน้าจอ noVNC ของตู้คอมพิวเตอร์บอท (mount ธีมและไอคอนแบรนด์ของ FeeJ)
8. **`caddy` (`caddy:2`, พอร์ต `80/443`)**: Reverse proxy ด้วย `Caddyfile.cloudflare` บังคับรับทราฟฟิกเฉพาะ IP ของ Cloudflare, ล้าง token/cookie ออกจาก access log และค้นหา `api:3100` ใหม่ทุก 1 วินาที

### 0.2 ข้อกำหนดเบื้องต้นของเครื่อง Ubuntu 24.04 LTS
- เครื่องปลายทางต้องเตรียมระบบพื้นฐานตาม `PRE-INSTALL.md` ส่วนที่ 0–5 เรียบร้อยแล้ว:
  - Ubuntu `24.04 LTS` (`x86_64`), user `sx` (`UID=1000`, `GID=1000`) อยู่ในกลุ่ม `sudo` และ `docker`
  - Docker Engine + Docker Compose Plugin (`live-restore: true`, `log-driver: local`)
  - UFW เปิด `2690/tcp` (SSH), `80/tcp`, `443/tcp`, `443/udp`
  - เครื่องใหม่ควรมี **RAM ≥ 8 GB** (แนะนำ `16–32 GB` หากเปิดหลายตู้คอมพิวเตอร์บอทพร้อมกัน) และ **ดิสก์ว่าง ≥ 25 GB**

### 0.3 คำสั่งตรวจความพร้อมก่อนเริ่ม (รันบนเครื่องใหม่ในฐานะ `sx`)
```bash
id sx
docker --version
docker compose version
psql --version
jq --version
zstd --version
free -h
df -h / /var/lib/docker
```
**ผลลัพธ์ที่ถูกต้อง:** `id sx` เป็น `1000:1000` และอยู่ในกลุ่ม `docker`, `docker compose` ใช้งานได้โดยไม่ติด permission denied, และดิสก์ `/` มีพื้นที่ว่างอย่างน้อย `25G`

### 0.4 กรณีผิดพลาด
- หาก `docker ps` ขึ้น `permission denied` ให้รัน `sudo usermod -aG docker sx` แล้วออกจาก SSH เข้าใหม่ 1 ครั้ง
- หากขาด `jq` หรือ `zstd` หรือ `psql 18` ให้กลับไปรัน `PRE-INSTALL.md` ส่วนที่ 1 ก่อน

---

## ส่วนที่ 1: เตรียมโฟลเดอร์, สิทธิ์ `chmod`/`chown`, Docker Networks & Volumes (พร้อม Compose Labels)

### 1.1 คำอธิบาย (ทำไมต้องใส่ Compose Labels และ `--internal` ให้ตรงเป๊ะ)
- บนเครื่อง `main` จริง Docker Compose โปรเจกต์ชื่อ `compose` ใช้เครือข่าย 4 วง (`compose_app`, `compose_edge`, `compose_control`, และ `compose_data` ที่ตั้ง **`internal=true`** เพื่อตัดฐานข้อมูลออกจากอินเทอร์เน็ตโดยสมบูรณ์) และ Named Volumes 7 ตัว (`compose_postgres`, `compose_pgdata`, `compose_appdata`, `compose_ingress`, `compose_webassets`, `compose_caddydata`, `compose_caddyconfig`)
- **ข้อควรระวังสำคัญ:** หากสร้างเครือข่ายหรือ volume ด้วย `docker network create` เฉยๆ โดยไม่มี `--label com.docker.compose.project=compose` ตัว `docker compose -p compose` จะฟ้องเตือนหรือ error ว่า `was found but has incorrect label`! สคริปต์ด้านล่างใส่ label และ `--internal` ครบตรงกับ `main` 100%

### 1.2 คำสั่งดำเนินการ (รันบนเครื่องใหม่ในฐานะ `sx`)
```bash
# 1) สร้างโครงสร้างโฟลเดอร์ของ FeeJ พร้อม permission ที่ถูกต้อง
install -d -m 750 /home/sx/rakazo
install -d -m 700 /home/sx/rakazo/live
install -d -m 750 /home/sx/.config/rakazo
install -d -m 755 /home/sx/.config/rakazo/theme
install -d -m 755 /home/sx/.config/rakazo/brand-20261202-drive
install -d -m 700 /home/sx/.config/rakazo/operator
sudo chown -R sx:sx /home/sx/rakazo /home/sx/.config/rakazo

# 2) สร้าง Docker Networks 4 วงของโปรเจกต์ compose พร้อม Compose Labels และ subnet ตรงกับ main
cat > /home/sx/rakazo/init-feej-docker.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

ensure_net() {
  local short="$1"
  local subnet="$2"
  local gw="$3"
  local is_internal="$4"
  local full="compose_${short}"

  if docker network inspect "$full" >/dev/null 2>&1; then
    local lbl intr
    lbl="$(docker network inspect "$full" --format '{{index .Labels "com.docker.compose.project"}}')"
    intr="$(docker network inspect "$full" --format '{{.Internal}}')"
    if [ "$lbl" = "compose" ] && [ "$intr" = "$is_internal" ]; then
      echo "[SKIP] network $full มีอยู่แล้วและ label/internal ถูกต้อง"
      return 0
    fi
    echo "[WARN] network $full มีอยู่เดิมแต่ label='$lbl' internal='$intr' (ต้องการ project=compose internal=$is_internal)"
    local attached
    attached="$(docker network inspect "$full" --format '{{len .Containers}}')"
    if [ "$attached" = "0" ]; then
      docker network rm "$full" >/dev/null
      echo "[FIX]  ลบ network ว่าง $full เพื่อสร้างใหม่ให้ติด label ถูกต้อง"
    else
      echo "[STOP] network $full มีคอนเทนเนอร์เกาะอยู่ $attached ตัว — ตรวจสอบเองก่อนลบ" >&2
      exit 1
    fi
  fi

  local args=(
    --driver bridge
    --subnet "$subnet"
    --gateway "$gw"
    --label "com.docker.compose.project=compose"
    --label "com.docker.compose.network=${short}"
  )
  if [ "$is_internal" = "true" ]; then
    args+=(--internal)
  fi
  docker network create "${args[@]}" "$full" >/dev/null
  echo "[OK]   สร้าง network $full ($subnet gw $gw internal=$is_internal)"
}

ensure_vol() {
  local short="$1"
  local full="compose_${short}"
  if docker volume inspect "$full" >/dev/null 2>&1; then
    local lbl
    lbl="$(docker volume inspect "$full" --format '{{index .Labels "com.docker.compose.project"}}')"
    if [ "$lbl" = "compose" ]; then
      echo "[SKIP] volume $full มีอยู่แล้วและ label ถูกต้อง"
      return 0
    fi
    echo "[WARN] volume $full มีอยู่แล้วแต่ไม่มี label com.docker.compose.project=compose (ดูวิธีแก้ในส่วนที่ 1.4 หาก docker compose แจ้งเตือน)"
    return 0
  fi
  docker volume create \
    --label "com.docker.compose.project=compose" \
    --label "com.docker.compose.volume=${short}" \
    "$full" >/dev/null
  echo "[OK]   สร้าง volume $full"
}

ensure_net app     172.18.0.0/16 172.18.0.1 false
ensure_net edge    172.19.0.0/16 172.19.0.1 false
ensure_net control 172.20.0.0/16 172.20.0.1 false
ensure_net data    172.21.0.0/16 172.21.0.1 true

for v in postgres pgdata appdata ingress webassets caddydata caddyconfig; do
  ensure_vol "$v"
done
EOF
chmod 750 /home/sx/rakazo/init-feej-docker.sh
bash /home/sx/rakazo/init-feej-docker.sh
```

### 1.3 คำสั่งตรวจความเรียบร้อย
```bash
stat -c '%a %U:%G %n' /home/sx/rakazo /home/sx/rakazo/live /home/sx/.config/rakazo /home/sx/.config/rakazo/theme /home/sx/.config/rakazo/brand-20261202-drive
for n in compose_app compose_edge compose_control compose_data; do
  docker network inspect "$n" --format '{{.Name}} internal={{.Internal}} project={{index .Labels "com.docker.compose.project"}} subnet={{range .IPAM.Config}}{{.Subnet}}{{end}}'
done
for v in compose_postgres compose_pgdata compose_appdata compose_ingress compose_webassets compose_caddydata compose_caddyconfig; do
  docker volume inspect "$v" --format '{{.Name}} project={{index .Labels "com.docker.compose.project"}}'
done
```
**ผลลัพธ์ที่ถูกต้อง:** ทั้ง 4 network และ 7 volume แสดง `project=compose` และ `compose_data` แสดง `internal=true`

### 1.4 กรณีผิดพลาด & คำสั่งแก้ไข
- **อาการ 1: `docker compose` ฟ้อง `volume compose_caddydata was found but has incorrect label` (เพราะเคยสร้างไว้ก่อนจาก `PRE-INSTALL.md`)**
  หาก volume นั้นยัง **ว่างเปล่า** (ยังไม่ได้ซิงก์ข้อมูลเข้า) ให้ลบแล้วสร้างใหม่ให้ติด label ด้วยสคริปต์:
  ```bash
  # เช็กก่อนว่าว่างจริง (ต้องได้ 0)
  for v in compose_caddydata compose_caddyconfig; do
    cnt="$(docker run --rm -v "${v}:/v:ro" alpine sh -c 'ls -A /v | wc -l')"
    echo "$v files=$cnt"
    if [ "$cnt" = "0" ]; then
      docker volume rm "$v"
    fi
  done
  bash /home/sx/rakazo/init-feej-docker.sh
  ```
  *(หาก volume มีข้อมูลอยู่แล้ว ห้ามลบ! ให้ย้ายข้อมูลออกชั่วคราวด้วย `tar` ก่อน หรือประกาศ `external: true` ใน `compose.local.yml` เฉพาะ volume นั้น)*

---

## ส่วนที่ 2: ตั้งค่าสิทธิ์ GitHub และ `git clone` ซอร์สโค้ดล่าสุด (`kevXd3v/FeeJBot.git`)

### 2.1 คำอธิบาย
- ซอร์สโค้ด FeeJ ล่าสุด (`Rakazo v0.49.0` + แพตช์ FeeJ + `INSTALL_FEEJ.md` + `infra/compose/release-feej.sh`) อยู่ที่ `https://github.com/kevXd3v/FeeJBot.git` บน branch **`main`** (และ `integration/feej-v0.49.0`, tag `feej-v0.49.0-5c32785c1`)
- **รันส่วนนี้ 2 ที่:**
  1. บน **เครื่อง Build/Worker** (เช่น `~/work/feej-build/src`) เพื่อใช้ Build Docker Image
  2. บน **เครื่อง Production ปลายทาง** (`/home/sx/rakazo`) เพื่อใช้ไฟล์ `infra/compose/docker-compose.prod.yml`, `docker-compose.prod.docker.yml`, `restrict-computer-egress.sh` และ `release-feej.sh`

### 2.2 ขั้นที่ 1: ตั้งค่าสิทธิ์เข้าถึง GitHub (กรณี Repo เป็น Private — เลือกวิธี A หรือ B)

#### วิธี 2A (แนะนำสำหรับเซิร์ฟเวอร์ — ใช้ SSH Deploy Key แบบ Read-Only ไม่ต้องเก็บรหัส/Token ส่วนตัว)
```bash
# 1) สร้าง SSH Deploy Key เฉพาะสำหรับดึงโค้ด FeeJBot
install -d -m 700 ~/.ssh
if [ ! -f ~/.ssh/id_feej_github ]; then
  ssh-keygen -t ed25519 -a 100 -f ~/.ssh/id_feej_github -N "" -C "sx@feej-deploy-key"
fi
chmod 600 ~/.ssh/id_feej_github
chmod 644 ~/.ssh/id_feej_github.pub

# 2) เพิ่ม Host Alias github-feej ลง ~/.ssh/config
if ! grep -q '^Host github-feej$' ~/.ssh/config 2>/dev/null; then
  cat >> ~/.ssh/config <<'EOF'

Host github-feej
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_feej_github
  IdentitiesOnly yes
EOF
  chmod 600 ~/.ssh/config
fi

# 3) เก็บ Host Key ของ github.com ลง known_hosts
touch ~/.ssh/known_hosts
ssh-keygen -R github.com -f ~/.ssh/known_hosts 2>/dev/null || true
ssh-keyscan -T 10 -H github.com >> ~/.ssh/known_hosts
chmod 600 ~/.ssh/known_hosts

# 4) พิมพ์ Public Key เพื่อนำไปวางใน GitHub: Repo kevXd3v/FeeJBot -> Settings -> Deploy keys -> Add deploy key (Read-only)
echo "=== นำ Public Key นี้ไปเพิ่มใน GitHub Deploy Keys (Read-only) ==="
cat ~/.ssh/id_feej_github.pub
```

#### วิธี 2B (ใช้ GitHub CLI `gh auth login` — สำหรับเครื่อง Build หรือเครื่องเจ้าของ)
```bash
sudo install -d -m 755 /etc/apt/keyrings
curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
  | sudo tee /etc/apt/keyrings/githubcli-archive-keyring.gpg >/dev/null
sudo chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
  | sudo tee /etc/apt/sources.list.d/github-cli.list >/dev/null
sudo apt-get update && sudo apt-get install -y gh

gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git
```

### 2.3 ขั้นที่ 2: Clone ซอร์สโค้ด FeeJ ล่าสุด
```bash
# <-- เลือก URL ตามวิธีที่ตั้งไว้: ถ้าใช้ 2A (Deploy Key) ให้ใช้ git@github-feej:kevXd3v/FeeJBot.git / ถ้าใช้ 2B ให้ใช้ https://github.com/kevXd3v/FeeJBot.git -->
FEEJ_REPO_URL="git@github-feej:kevXd3v/FeeJBot.git"
TARGET_DIR="/home/sx/rakazo"   # บนเครื่อง Build เปลี่ยนเป็น "/home/sx/work/feej-build/src"

if [ -d "${TARGET_DIR}/.git" ]; then
  git -C "$TARGET_DIR" fetch --tags origin
  git -C "$TARGET_DIR" checkout main
  git -C "$TARGET_DIR" pull --ff-only origin main
else
  # หากโฟลเดอร์ TARGET_DIR ถูกสร้างไว้แล้วแต่มีแค่ subfolder live/ ให้ clone เข้า temp แล้วย้าย
  TMP_CLONE="${TARGET_DIR}.clone-tmp"
  rm -rf "$TMP_CLONE"
  git clone --branch main "$FEEJ_REPO_URL" "$TMP_CLONE"
  mkdir -p "$TARGET_DIR"
  rsync -a "$TMP_CLONE/" "$TARGET_DIR/"
  rm -rf "$TMP_CLONE"
fi

git -C "$TARGET_DIR" log -n 5 --oneline
```

### 2.4 คำสั่งตรวจความเรียบร้อย
```bash
git -C /home/sx/rakazo status --short --branch
git -C /home/sx/rakazo log -n 3 --oneline
ls -lh /home/sx/rakazo/infra/compose/docker-compose.prod.yml \
       /home/sx/rakazo/infra/compose/docker-compose.prod.docker.yml \
       /home/sx/rakazo/infra/compose/restrict-computer-egress.sh \
       /home/sx/rakazo/infra/compose/release-feej.sh
```
**ผลลัพธ์ที่ถูกต้อง:** อยู่บน branch `main`, working tree สะอาด และเห็นไฟล์ compose + script ครบทุกตัว

### 2.5 กรณีผิดพลาด & คำสั่งแก้ไข
- **อาการ 1: `Permission denied (publickey)` ตอน clone ด้วย SSH**
  ```bash
  chmod 700 ~/.ssh && chmod 600 ~/.ssh/id_feej_github ~/.ssh/config ~/.ssh/known_hosts
  ssh -T -v git@github-feej 2>&1 | tail -n 15
  # ต้องเห็นข้อความ "Hi kevXd3v/FeeJBot! You've successfully authenticated"
  ```
- **อาการ 2: `git pull --ff-only` แจ้งว่า branch diverge**
  อย่าใช้ `git reset --hard` ทับงานคนอื่น ให้เช็กก่อนว่ามีการแก้ไขค้างหรือไม่ด้วย `git -C /home/sx/rakazo status` และ `git -C /home/sx/rakazo diff --stat`

---

## ส่วนที่ 3: Build อิมเมจ `rakazo/app` และ `rakazo/computer` (ทำบนเครื่อง Build แยก) + โหลดลงเครื่องใหม่

### 3.1 คำอธิบาย
- FeeJ ต้องใช้ Docker Image 2 ตัวที่สร้างจาก commit เดียวกัน:
  1. **`rakazo/app:feej-${SHORT_SHA}`** (build จาก `infra/compose/Dockerfile` พร้อมส่ง `--build-arg GIT_SHA=${SHORT_SHA}`)
  2. **`rakazo/computer:feej-${SHORT_SHA}`** (build จาก `infra/sandboxes/computer/Dockerfile` สำหรับ sandbox บอทที่มี Chromium/Desktop)
- เราทำไฟล์ออกเป็น `app.tar.zst`, `computer.tar.zst`, `SHA256SUMS`, และ `IMAGE_IDS` เพื่อให้ส่งไปโหลดบนเครื่องใหม่แบบ **ตรวจแฮชทุกไฟล์** และไม่ใช้ CPU/RAM ของเครื่อง Production

### 3.2 วิธี 3A (มาตรฐาน — รันบนเครื่อง Build ที่มีดิสก์ว่าง ≥ 25 GB และ RAM ≥ 8 GB)
```bash
# รันบนเครื่อง Build (เช่น worker หรือเครื่อง build แยก) ในฐานะ sx
BUILD_SRC="/home/sx/work/feej-build/src"
OUT_DIR="/home/sx/work/feej-build/release"
install -d -m 700 "$OUT_DIR"

FULL_SHA="$(git -C "$BUILD_SRC" rev-parse HEAD)"
SHORT_SHA="${FULL_SHA:0:9}"
APP_TAG="rakazo/app:feej-${SHORT_SHA}"
COMP_TAG="rakazo/computer:feej-${SHORT_SHA}"
echo "Building FeeJ commit=${FULL_SHA} tags=${APP_TAG} & ${COMP_TAG}"

# 1) สร้าง Buildx builder ชั่วคราวพร้อมจำกัด RAM ไม่ให้เครื่องค้าง
BUILDER_NAME="feej-builder-${BASHPID}"
trap 'docker buildx rm "$BUILDER_NAME" >/dev/null 2>&1 || true' EXIT
docker buildx create --name "$BUILDER_NAME" \
  --driver docker-container \
  --driver-opt image=moby/buildkit:buildx-stable-1,memory=6g,memory-swap=6g >/dev/null

# 2) Build rakazo/app (ส่งออกเป็น Docker archive บีบอัด zstd)
docker buildx build --builder "$BUILDER_NAME" --progress plain \
  -f "${BUILD_SRC}/infra/compose/Dockerfile" \
  --build-arg "GIT_SHA=${SHORT_SHA}" \
  --label "org.opencontainers.image.revision=${FULL_SHA}" \
  --output "type=docker,dest=${OUT_DIR}/app.tar.zst,compression=zstd" \
  -t "$APP_TAG" \
  "$BUILD_SRC"

# 3) Build rakazo/computer (ตู้คอมพิวเตอร์บอท/Chromium)
docker buildx build --builder "$BUILDER_NAME" --progress plain \
  -f "${BUILD_SRC}/infra/sandboxes/computer/Dockerfile" \
  --label "org.opencontainers.image.revision=${FULL_SHA}" \
  --output "type=docker,dest=${OUT_DIR}/computer.tar.zst,compression=zstd" \
  -t "$COMP_TAG" \
  "${BUILD_SRC}/infra/sandboxes/computer"

# 4) โหลดทดสอบบนเครื่อง Build เพื่อดึง Image ID (sha256) จริงและสร้าง SHA256SUMS + IMAGE_IDS
zstd -dc "${OUT_DIR}/app.tar.zst" | docker load
zstd -dc "${OUT_DIR}/computer.tar.zst" | docker load

# 5) ตรวจ native addons 7 ตัวใน app image (ต้องผ่าน 0 error)
docker run --rm --network none --entrypoint bash "$APP_TAG" infra/compose/check-native-addons.sh

# 6) บันทึก IMAGE_IDS และ SHA256SUMS
APP_ID="$(docker image inspect "$APP_TAG" --format '{{.Id}}')"
COMP_ID="$(docker image inspect "$COMP_TAG" --format '{{.Id}}')"
cat > "${OUT_DIR}/IMAGE_IDS" <<EOF
app ${APP_ID}
computer ${COMP_ID}
EOF
(cd "$OUT_DIR" && sha256sum app.tar.zst computer.tar.zst > SHA256SUMS)
chmod 600 "${OUT_DIR}/IMAGE_IDS" "${OUT_DIR}/SHA256SUMS"
ls -lh "$OUT_DIR"
cat "${OUT_DIR}/IMAGE_IDS"
```

### 3.3 วิธี 3B (โหมดประหยัดดิสก์/แรม — สำหรับเครื่อง `worker` ที่มีดิสก์ว่างจำกัด 6–10 GB)
*(แยก build ทีละ stage ด้วย OCI slim context + disk guard ตัดจบอัตโนมัติถ้าดิสก์เหลือน้อยกว่า 3,000 MB — ผ่านการทดสอบจริงตอน build รุ่น `5c32785c1`)*
```bash
# รันบน worker (ผ่าน ~/work/bin/heavy ถ้ามี)
BUILD_SRC="/home/sx/work/feej-build/src"
WORK_DIR="/home/sx/work/feej-build"
OUT_DIR="${WORK_DIR}/release"
OCI_DIR="${WORK_DIR}/oci"
EMPTY_DIR="${WORK_DIR}/empty"
mkdir -p "$OUT_DIR" "$OCI_DIR" "$EMPTY_DIR" "${WORK_DIR}/logs"

FULL_SHA="$(git -C "$BUILD_SRC" rev-parse HEAD)"
SHORT_SHA="${FULL_SHA:0:9}"
APP_TAG="rakazo/app:feej-${SHORT_SHA}"
COMP_TAG="rakazo/computer:feej-${SHORT_SHA}"

free_mib() { df -m / | awk 'NR==2{print $4}'; }
BUILDER_NAME="feej-slim-${BASHPID}"
GUARD_PID=""
cleanup() {
  [ -n "$GUARD_PID" ] && kill "$GUARD_PID" 2>/dev/null || true
  docker buildx rm "$BUILDER_NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

run_stage() {
  local name="$1"; shift
  (( $(free_mib) > 3000 )) || { echo "STOP: ดิสก์ว่างน้อยกว่า 3000 MiB"; exit 72; }
  docker buildx rm "$BUILDER_NAME" >/dev/null 2>&1 || true
  docker buildx create --name "$BUILDER_NAME" \
    --driver docker-container \
    --driver-opt image=moby/buildkit:buildx-stable-1,memory=4g,memory-swap=4g >/dev/null
  docker buildx build --builder "$BUILDER_NAME" --progress plain "$@" > "${WORK_DIR}/logs/img-${name}.log" 2>&1 &
  local pid=$!
  (while sleep 2; do if (( $(free_mib) < 3000 )); then echo "DISK GUARD STOP" >&2; kill "$pid" 2>/dev/null || true; break; fi; done) &
  GUARD_PID=$!
  wait "$pid" || { tail -n 15 "${WORK_DIR}/logs/img-${name}.log"; exit 1; }
  kill "$GUARD_PID" 2>/dev/null || true; GUARD_PID=""
  docker buildx rm "$BUILDER_NAME" >/dev/null 2>&1 || true
}

for s in deps build-server build-web; do
  if [ ! -e "${OCI_DIR}/${s}-slim/index.json" ]; then
    run_stage "$s" -f "${BUILD_SRC}/infra/compose/Dockerfile" --target "$s" \
      --output "type=oci,dest=${OCI_DIR}/${s},tar=false,compression=zstd,force-compression=true" "$BUILD_SRC"
    {
      echo 'FROM scratch'
      case "$s" in
        deps) echo 'COPY --from=prev /usr/local/share/corepack /usr/local/share/corepack'; echo 'COPY --from=prev /app /app' ;;
        build-server) echo 'COPY --from=prev /app /app' ;;
        build-web) echo 'COPY --from=prev /app/apps/web /app/apps/web'; echo 'COPY --from=prev /app/lingui.config.ts /app/lingui.config.ts' ;;
      esac
    } > "${WORK_DIR}/slim.${s}"
    run_stage "${s}-slim" -f "${WORK_DIR}/slim.${s}" \
      --build-context "prev=oci-layout://${OCI_DIR}/${s}" \
      --output "type=oci,dest=${OCI_DIR}/${s}-slim,tar=false,compression=zstd,force-compression=true" "$EMPTY_DIR"
    rm -rf "${OCI_DIR}/${s}"
  fi
done

run_stage final -f "${BUILD_SRC}/infra/compose/Dockerfile" \
  --build-arg "GIT_SHA=${SHORT_SHA}" \
  --label "org.opencontainers.image.revision=${FULL_SHA}" \
  --build-context "manifests=oci-layout://${OCI_DIR}/deps-slim" \
  --build-context "deps=oci-layout://${OCI_DIR}/deps-slim" \
  --build-context "build-server=oci-layout://${OCI_DIR}/build-server-slim" \
  --build-context "build-web=oci-layout://${OCI_DIR}/build-web-slim" \
  --output "type=docker,dest=${OUT_DIR}/app.tar.zst,compression=zstd" \
  -t "$APP_TAG" "$BUILD_SRC"

run_stage computer -f "${BUILD_SRC}/infra/sandboxes/computer/Dockerfile" \
  --label "org.opencontainers.image.revision=${FULL_SHA}" \
  --output "type=docker,dest=${OUT_DIR}/computer.tar.zst,compression=zstd" \
  -t "$COMP_TAG" "${BUILD_SRC}/infra/sandboxes/computer"

rm -rf "$OCI_DIR"
```

### 3.4 ส่ง Release Bundle เข้าเครื่องใหม่ + ตรวจ SHA-256 + โหลดเข้า Docker
```bash
# ขั้นที่ 1: รันบนเครื่อง Build — ส่งไฟล์ไปวางที่เครื่องใหม่ /home/sx/rakazo/live/
NEW_MAIN_IP="203.0.113.10"   # <-- แก้เป็น IP เครื่องใหม่
OUT_DIR="/home/sx/work/feej-build/release"

[[ "$NEW_MAIN_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "กรุณาใส่ IP จริงใน NEW_MAIN_IP"; exit 1; }
rsync -avP --bwlimit=50000 -e "ssh -p 2690" \
  "${OUT_DIR}/app.tar.zst" \
  "${OUT_DIR}/computer.tar.zst" \
  "${OUT_DIR}/SHA256SUMS" \
  "${OUT_DIR}/IMAGE_IDS" \
  "sx@${NEW_MAIN_IP}:/home/sx/rakazo/live/"
```

```bash
# ขั้นที่ 2: รันบนเครื่องใหม่ในฐานะ sx — ตรวจแฮช + โหลดอิมเมจ + ตรวจ IMAGE_IDS & native addons
cd /home/sx/rakazo/live
sha256sum -c SHA256SUMS

zstd -dc app.tar.zst | docker load
zstd -dc computer.tar.zst | docker load

# ดึงชื่อ tag ล่าสุดที่เพิ่งโหลดและเทียบ Image ID กับไฟล์ IMAGE_IDS
APP_ID_EXPECTED="$(awk '$1=="app"{print $2}' IMAGE_IDS)"
COMP_ID_EXPECTED="$(awk '$1=="computer"{print $2}' IMAGE_IDS)"
APP_TAG="$(docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' --no-trunc | awk -v id="$APP_ID_EXPECTED" '$2==id{print $1; exit}')"
COMP_TAG="$(docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' --no-trunc | awk -v id="$COMP_ID_EXPECTED" '$2==id{print $1; exit}')"

echo "Loaded APP_TAG=${APP_TAG} (${APP_ID_EXPECTED})"
echo "Loaded COMP_TAG=${COMP_TAG} (${COMP_ID_EXPECTED})"
[ -n "$APP_TAG" ] && [ -n "$COMP_TAG" ] || { echo "ERROR: Image ID ไม่ตรงกับ IMAGE_IDS!"; exit 1; }

# ทดสอบ native addons 7 ตัวในเครื่องปลายทางจริง (ไม่เปิดเน็ต)
docker run --rm --network none --entrypoint bash "$APP_TAG" infra/compose/check-native-addons.sh
```

### 3.5 คำสั่งตรวจความเรียบร้อย
```bash
docker images 'rakazo/*' --format 'table {{.Repository}}\t{{.Tag}}\t{{.ID}}\t{{.Size}}'
```
**ผลลัพธ์ที่ถูกต้อง:** เห็นทั้ง `rakazo/app:feej-xxxxxxxxx` และ `rakazo/computer:feej-xxxxxxxxx` ครบ และคำสั่ง `check-native-addons.sh` คืน exit code `0`

### 3.6 กรณีผิดพลาด & คำสั่งแก้ไข
- **อาการ 1: `sha256sum -c SHA256SUMS` ขึ้น `FAILED`**
  ไฟล์ส่งไม่ครบหรือขาดตอน ให้ส่งซ้ำด้วย `rsync --partial --inplace` แล้วตรวจ `sha256sum -c SHA256SUMS` ใหม่ ห้าม `docker load` ไฟล์ที่แฮชไม่ตรง!
- **อาการ 2: `check-native-addons.sh` พัง (เช่น `Illegal instruction` หรือ `ERR_DLOPEN_FAILED`)**
  เกิดจาก build บน CPU/Arch คนละตระกูล (เช่น ARM vs x86_64) — ต้อง build ใหม่บนเครื่อง `x86_64`

---

## ส่วนที่ 4: สร้าง `.env`, ไฟล์ Overlay (`compose.local.yml`, `compose.feej-live.yml`), Brand Icons 10 ไฟล์ & `Caddyfile.cloudflare`

### 4.1 คำอธิบาย (ตัวแปรสำคัญ & กับดักที่ต้องระวัง)
- **รหัสผ่าน DB (`POSTGRES_PASSWORD`, `POSTGRES_APP_PASSWORD`)**: ต้องเป็น hex/alphanumeric ล้วน ห้ามมี `@ : / ? # %` เพราะ Compose จะเอาไปต่อใน `DATABASE_URL`
- **`ENCRYPTION_KEY`**: ต้องเป็น **hex 64 ตัวอักษร (= 32 bytes)** เป๊ะ — **สำคัญมาก: ถ้าย้ายข้อมูลจากเครื่อง `main` เดิม ให้ข้ามสคริปต์สุ่มคีย์ในข้อ 4.2 แล้วไปคัดลอก `.env` เดิมในส่วนที่ 7 แทน!**
- **กับดัก `EISDIR` ของ Docker Bind-Mount Brand Icons**: `compose.local.yml` ทำ bind-mount ไฟล์ไอคอน 10 ไฟล์ใน `/home/sx/.config/rakazo/brand-20261202-drive/` เข้า `/app/apps/web/dist/` หากไฟล์ใดไฟล์หนึ่งยังไม่มีอยู่บน host ก่อนสั่ง `docker compose up` ตัว Docker จะแอบสร้างเป็น **โฟลเดอร์เปล่า** แทนไฟล์ ทำให้ `compose-web` พังด้วย `EISDIR`! ดังนั้นต้องเตรียมไฟล์ครบทั้ง 10 ไฟล์ก่อนเสมอ!

### 4.2 สร้าง `/home/sx/rakazo/.env` (`chmod 600`) สำหรับการติดตั้งเครื่องใหม่เอี่ยม
*(หากเป็นการย้ายข้อมูลจาก `main` เดิม ให้ใช้ `.env` เดิมในส่วนที่ 7 แทน — อย่าสุ่มทับ!)*
```bash
# <-- แก้เฉพาะโดเมนจริงของ FeeJ ตรงบรรทัดนี้ -->
FEEJ_HOST="bot.feejay.tech"

if [ -s /home/sx/rakazo/.env ]; then
  echo "STOP: พบไฟล์ /home/sx/rakazo/.env อยู่แล้ว — หากต้องการสร้างใหม่ให้สำรองไฟล์เดิมก่อน (mv .env .env.bak)"
  exit 1
fi

PG_OWNER_PASS="$(openssl rand -hex 16)"
PG_APP_PASS="$(openssl rand -hex 16)"
AUTH_SECRET="$(openssl rand -hex 32)"
ENC_KEY="$(openssl rand -hex 32)"
SUPERVISOR_TKN="$(openssl rand -hex 24)"
SCREEN_SECRET="$(openssl rand -hex 24)"

umask 077
cat > /home/sx/rakazo/.env <<EOF
NODE_ENV=production

# 1) โดเมนและ Origin หลัก (ต้องตรงกันทุกบรรทัด)
RAKAZO_HOST=${FEEJ_HOST}
BETTER_AUTH_URL=https://${FEEJ_HOST}
WEB_ORIGIN=https://${FEEJ_HOST}
API_URL=https://${FEEJ_HOST}
CADDYFILE_PATH=/home/sx/.config/rakazo/Caddyfile.cloudflare

# 2) PostgreSQL 18 (แยก Owner กับ Runtime App Role ที่มี RLS)
POSTGRES_USER=rakazo
POSTGRES_DB=rakazo
POSTGRES_PASSWORD=${PG_OWNER_PASS}
POSTGRES_APP_PASSWORD=${PG_APP_PASS}

# 3) คีย์ความลับหลักของระบบ (สุ่มแยกกันทุกตัว ห้ามใช้ซ้ำ!)
BETTER_AUTH_SECRET=${AUTH_SECRET}
ENCRYPTION_KEY=${ENC_KEY}
CONTENT_ENCRYPTION=on
SECRET_STORE=encrypted
SANDBOX_SUPERVISOR_TOKEN=${SUPERVISOR_TKN}
SCREEN_PROXY_SECRET=${SCREEN_SECRET}

# 4) Runtime, Queue, Drain (จำเป็นสำหรับ Zero-Downtime Rolling Upgrade!)
WAKEUP_DRIVER=graphile
AGENT_RUNTIME=pi
RUN_DRAIN_ENABLED=true
SANDBOX_PROVIDER=docker
COMPUTER_DEFAULT_MODE=team
SANDBOX_IDLE_MS=600000
RAKAZO_COMPUTER_MEMORY=2g
RAKAZO_COMPUTER_CPUS=2
RAKAZO_COMPUTER_PIDS_LIMIT=2048
RAKAZO_THEME=/theme/theme.json

# 5) การสมัครสมาชิก (เปิดชั่วคราวตอนสร้างบัญชี Admin คนแรก แล้วเปลี่ยนเป็น false ในส่วนที่ 6.5!)
SIGNUPS_ENABLED=true
AUTH_RATE_LIMIT_ENABLED=true

# 6) AI Model Provider (ใส่ API Key หรือ Gateway จริงของคุณหลังสร้างไฟล์ด้วย nano/vim)
PI_DEFAULT_PROVIDER=openrouter
PI_DEFAULT_MODEL=anthropic/claude-sonnet-4
OPENROUTER_API_KEY=
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
RAKAZO_DEPLOYMENT_GATEWAY=
EOF

chown sx:sx /home/sx/rakazo/.env
chmod 600 /home/sx/rakazo/.env
echo "สร้าง /home/sx/rakazo/.env เรียบร้อย (สิทธิ์ 600) — กรุณาใส่ API Key ของ AI Provider ในส่วนที่ 6 ก่อนใช้งานบอท"
```

### 4.3 เตรียมไฟล์ Brand Icons 10 ไฟล์และ `theme.json` (ป้องกันบั๊ก `EISDIR` ของ Docker)
- **กรณีที่ 1 (มีเครื่อง `main` เดิมอยู่):** ซิงก์โฟลเดอร์แบรนด์และธีมจริงมาจาก `old-main`:
  ```bash
  rsync -aH --numeric-ids old-main:/home/sx/.config/rakazo/brand-20261202-drive/ /home/sx/.config/rakazo/brand-20261202-drive/
  rsync -aH --numeric-ids old-main:/home/sx/.config/rakazo/theme/ /home/sx/.config/rakazo/theme/
  chmod 755 /home/sx/.config/rakazo/brand-20261202-drive /home/sx/.config/rakazo/theme
  ```
- **กรณีที่ 2 (ติดตั้งเครื่องใหม่เอี่ยม ไม่มีเครื่องเก่าให้ดึง):** ดึงไฟล์ไอคอนเริ่มต้นออกมาจากอิมเมจ `rakazo/app` เองเพื่อให้มีไฟล์ครบทั้ง 10 ตัว (ไม่ให้ Docker สร้างโฟลเดอร์ปลอม):
  ```bash
  APP_ID_EXPECTED="$(awk '$1=="app"{print $2}' /home/sx/rakazo/live/IMAGE_IDS)"
  APP_TAG="$(docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' --no-trunc | awk -v id="$APP_ID_EXPECTED" '$2==id{print $1; exit}')"
  BRAND_DIR="/home/sx/.config/rakazo/brand-20261202-drive"
  THEME_DIR="/home/sx/.config/rakazo/theme"
  install -d -m 755 "$BRAND_DIR" "$THEME_DIR"

  # คัดลอกไฟล์เริ่มต้นจาก dist ใน image (ถ้าไฟล์ไหนไม่มีจะสร้างไฟล์ว่าง/JSON เปล่ากัน EISDIR)
  docker run --rm --network none -v "${BRAND_DIR}:/out" --entrypoint sh "$APP_TAG" -c '
    for f in favicon.ico favicon.png favicon-32x32.png favicon-16x16.png apple-touch-icon.png icon-192.png icon-512.png og-image.png feej-mascot-v1.webp feej-integration-directory-v1.json; do
      if [ -f "/app/apps/web/dist/$f" ] && [ ! -f "/out/$f" ]; then
        cp "/app/apps/web/dist/$f" "/out/$f"
      fi
    done
  '
  [ -f "${BRAND_DIR}/feej-integration-directory-v1.json" ] || echo '[]' > "${BRAND_DIR}/feej-integration-directory-v1.json"
  for f in favicon.ico favicon.png favicon-32x32.png favicon-16x16.png apple-touch-icon.png icon-192.png icon-512.png og-image.png feej-mascot-v1.webp; do
    [ -f "${BRAND_DIR}/${f}" ] || : > "${BRAND_DIR}/${f}"
  done
  [ -f "${THEME_DIR}/theme.json" ] || echo '{}' > "${THEME_DIR}/theme.json"
  chown -R sx:sx "$BRAND_DIR" "$THEME_DIR"
  ```

### 4.4 สร้างไฟล์ Overlay `compose.local.yml`, `compose.feej-live.yml` และ `Caddyfile.cloudflare`

#### 1) สร้าง `/home/sx/.config/rakazo/compose.local.yml` (เลือกโหมด A หรือ โหมด B)

**โหมด A (มาตรฐาน — เครื่องแยกสำหรับ FeeJ โดยเฉพาะ หรือใช้ `Caddyfile.cloudflare` ตรง):**
```bash
cat > /home/sx/.config/rakazo/compose.local.yml <<'EOF'
# FeeJ local overrides (Standalone FeeJ host with Caddyfile.cloudflare)
services:
  web:
    environment:
      RAKAZO_THEME: ${RAKAZO_THEME:-/theme/theme.json}
    volumes:
      - /home/sx/.config/rakazo/theme:/theme:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon.ico:/app/apps/web/dist/favicon.ico:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon.png:/app/apps/web/dist/favicon.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon-32x32.png:/app/apps/web/dist/favicon-32x32.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon-16x16.png:/app/apps/web/dist/favicon-16x16.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/apple-touch-icon.png:/app/apps/web/dist/apple-touch-icon.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/icon-192.png:/app/apps/web/dist/icon-192.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/icon-512.png:/app/apps/web/dist/icon-512.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/og-image.png:/app/apps/web/dist/og-image.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/feej-mascot-v1.webp:/app/apps/web/dist/feej-mascot-v1.webp:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/feej-integration-directory-v1.json:/app/apps/web/dist/feej-integration-directory-v1.json:ro
  caddy:
    volumes:
      - /home/sx/.config/rakazo/Caddyfile.cloudflare:/etc/caddy/Caddyfile:ro
EOF
chmod 644 /home/sx/.config/rakazo/compose.local.yml
```

**โหมด B (เครื่อง `main` ใหม่ที่รันร่วมกับ SXBET / `connect.sxbiz.co` / `boot-steady.json`):**
```bash
cat > /home/sx/.config/rakazo/compose.local.yml <<'EOF'
# FeeJ local overrides (Shared SYNAPX main host using Caddy JSON boot-steady.json)
services:
  web:
    environment:
      RAKAZO_THEME: ${RAKAZO_THEME:-/theme/theme.json}
    volumes:
      - /home/sx/.config/rakazo/theme:/theme:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon.ico:/app/apps/web/dist/favicon.ico:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon.png:/app/apps/web/dist/favicon.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon-32x32.png:/app/apps/web/dist/favicon-32x32.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/favicon-16x16.png:/app/apps/web/dist/favicon-16x16.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/apple-touch-icon.png:/app/apps/web/dist/apple-touch-icon.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/icon-192.png:/app/apps/web/dist/icon-192.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/icon-512.png:/app/apps/web/dist/icon-512.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/og-image.png:/app/apps/web/dist/og-image.png:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/feej-mascot-v1.webp:/app/apps/web/dist/feej-mascot-v1.webp:ro
      - /home/sx/.config/rakazo/brand-20261202-drive/feej-integration-directory-v1.json:/app/apps/web/dist/feej-integration-directory-v1.json:ro
  caddy:
    command: [caddy, run, --config, /data/sx-connect-bh54-v1/boot-steady.json]
    networks:
      sx_connect_bh54_transit_v1: {}
networks:
  sx_connect_bh54_transit_v1:
    external: true
    name: sx-connect-bh54-transit-v1
EOF
chmod 644 /home/sx/.config/rakazo/compose.local.yml
```

#### 2) สร้าง `/home/sx/.config/rakazo/compose.feej-live.yml` (`chmod 600`) ชี้ไปยังอิมเมจที่โหลดไว้จริง
```bash
APP_ID_EXPECTED="$(awk '$1=="app"{print $2}' /home/sx/rakazo/live/IMAGE_IDS)"
COMP_ID_EXPECTED="$(awk '$1=="computer"{print $2}' /home/sx/rakazo/live/IMAGE_IDS)"
APP_TAG="$(docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' --no-trunc | awk -v id="$APP_ID_EXPECTED" '$2==id{print $1; exit}')"
COMP_TAG="$(docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' --no-trunc | awk -v id="$COMP_ID_EXPECTED" '$2==id{print $1; exit}')"
[ -n "$APP_TAG" ] && [ -n "$COMP_TAG" ] || { echo "ERROR: โหลดอิมเมจในส่วนที่ 3.4 ก่อน!"; exit 1; }

cat > /home/sx/.config/rakazo/compose.feej-live.yml <<EOF
x-img: &img ${APP_TAG}
services:
  migrate:
    image: *img
  api:
    image: *img
    stop_grace_period: 30s
    environment:
      SANDBOX_IDLE_MS: "600000"
      RUN_DRAIN_ENABLED: "true"
  worker:
    image: *img
    environment:
      SANDBOX_IDLE_MS: "600000"
      RUN_DRAIN_ENABLED: "true"
  web:
    image: *img
  supervisor:
    image: *img
    environment:
      RAKAZO_COMPUTER_IMAGE: ${COMP_TAG}
EOF
chmod 600 /home/sx/.config/rakazo/compose.feej-live.yml
cp /home/sx/.config/rakazo/compose.feej-live.yml /home/sx/rakazo/live/compose.feej-1230.yml
chmod 600 /home/sx/rakazo/live/compose.feej-1230.yml
```

#### 3) สร้าง `/home/sx/.config/rakazo/Caddyfile.cloudflare`
```bash
cat > /home/sx/.config/rakazo/Caddyfile.cloudflare <<'EOF'
{
	order abort first
	servers {
		trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
		client_ip_headers CF-Connecting-IP
		trusted_proxies_strict
	}
}

(cloudflare_only) {
	@direct_origin not remote_ip 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
	abort @direct_origin
}

(access_log) {
	log {
		output stdout
		format filter {
			wrap json
			request>headers>Authorization delete
			request>headers>Proxy-Authorization delete
			request>headers>Cookie delete
			request>headers>Referer delete
			resp_headers>Set-Cookie delete
			resp_headers>Location delete
			request>uri regexp "(/reset-password/|/novnc/session/[a-z]+/|/api/v1/pages/shared/|^/p/)[^/?#&]*|([?&](?:token|_token|code|state|ticket|access_token|id_token|hub\.verify_token|path)=)[^&#]*" "${1}${2}REDACTED"
		}
	}
}

(deploy_retry) {
	lb_try_duration 10s
	lb_try_interval 250ms
}

(api) {
	reverse_proxy {
		dynamic a api 3100 {
			refresh 1s
		}
		lb_policy least_conn
		fail_duration 2s
		import deploy_retry
		header_up X-Forwarded-For {client_ip}
	}
}

http://{$RAKAZO_HOST:bot.feejay.tech} {
	import cloudflare_only
	redir https://{$RAKAZO_HOST:bot.feejay.tech}{uri} 308
}

:80 {
	abort
}

{$RAKAZO_HOST:bot.feejay.tech} {
	import cloudflare_only
	import access_log
	encode zstd gzip

	@hsts not host localhost 127.0.0.1
	header @hsts Strict-Transport-Security "max-age=31536000"
	header X-Content-Type-Options nosniff
	@framed not path /computer-screen/sdk/ASP/container.html
	header @framed X-Frame-Options SAMEORIGIN
	@sharedPage path /p/*
	header @sharedPage {
		X-Robots-Tag "noindex, nofollow"
		Referrer-Policy no-referrer
	}

	@api path /health /api/* /rpc/*
	handle @api {
		import api
	}

	handle {
		reverse_proxy web:5173 {
			import deploy_retry
		}
	}
}
EOF
chmod 644 /home/sx/.config/rakazo/Caddyfile.cloudflare
```

### 4.5 คำสั่งตรวจความเรียบร้อย (ตรวจ Compose Config โดยไม่เปิดคอนเทนเนอร์)
```bash
stat -c '%a %U:%G %n' /home/sx/rakazo/.env /home/sx/.config/rakazo/compose.feej-live.yml /home/sx/.config/rakazo/compose.local.yml /home/sx/.config/rakazo/Caddyfile.cloudflare

# ตรวจว่าไฟล์แบรนด์ครบ 10 ไฟล์และเป็นไฟล์จริง (-f) ไม่ใช่โฟลเดอร์
for f in favicon.ico favicon.png favicon-32x32.png favicon-16x16.png apple-touch-icon.png icon-192.png icon-512.png og-image.png feej-mascot-v1.webp feej-integration-directory-v1.json; do
  test -f "/home/sx/.config/rakazo/brand-20261202-drive/$f" && echo "[OK] $f" || echo "[MISSING_OR_DIR] $f"
done

# ตรวจโครงสร้าง Compose config ทั้งหมด (ต้อง exit 0 ไม่มี missing env)
docker compose -p compose --env-file /home/sx/rakazo/.env \
  -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml \
  -f /home/sx/rakazo/infra/compose/docker-compose.prod.docker.yml \
  -f /home/sx/.config/rakazo/compose.local.yml \
  -f /home/sx/.config/rakazo/compose.feej-live.yml \
  config --services
```

### 4.6 กรณีผิดพลาด & คำสั่งแก้ไข
- **อาการ 1: `docker compose config` ฟ้อง `required variable ... is missing a value`**
  ตรวจชื่อคีย์ใน `/home/sx/rakazo/.env` (ไม่พิมพ์ค่า) ด้วย `grep -E '^(POSTGRES_PASSWORD|POSTGRES_APP_PASSWORD|SANDBOX_SUPERVISOR_TOKEN|SCREEN_PROXY_SECRET|BETTER_AUTH_SECRET|ENCRYPTION_KEY)=' /home/sx/rakazo/.env | cut -d= -f1`
- **อาการ 2: `compose.local.yml` โหมด B ฟ้อง `network sx-connect-bh54-transit-v1 declared as external, but could not be found`**
  หากเป็นเครื่องแยกสำหรับ FeeJ โดยเฉพาะให้สลับไปใช้ **โหมด A** ในข้อ 4.4 แทน (หรือสร้าง network `sx-connect-bh54-transit-v1` จาก `PRE-INSTALL.md` ส่วนที่ 7)

---

## ส่วนที่ 5: ล็อกความปลอดภัยเครือข่ายตู้คอมพิวเตอร์บอท (`restrict-computer-egress.sh`) & Docker Address Pools

### 5.1 คำอธิบาย
- เมื่อบอทเปิดตู้คอมพิวเตอร์ (`rakazo-bot-*`) บอทสามารถรัน shell และเบราว์เซอร์ได้ สคริปต์ `restrict-computer-egress.sh` ของ Rakazo v0.49.0 จะสร้างกฎ `DOCKER-USER` firewall บล็อกไม่ให้ตู้คอมพิวเตอร์บอทยิงเข้า Cloud Metadata (`169.254.169.254`), localhost/host IP, หรือเครือข่ายภายใน (`RFC1918`, IPv6 ULA/link-local) แต่ยังออกอินเทอร์เน็ตปกติได้
- นอกจากนี้ ควรเพิ่ม `default-address-pools` ใน `/etc/docker/daemon.json` เผื่อกรณีเปิดตู้คอมพิวเตอร์บอทหลายสิบตู้พร้อมกัน จะได้ไม่ชนเพดาน subnet ของ Docker (`all predefined address pools have been fully subnetted`)

### 5.2 คำสั่งดำเนินการ (รันบนเครื่องใหม่ในฐานะ `sx` พร้อม `sudo`)
```bash
# 1) รันสคริปต์ล็อก egress ของตู้คอมพิวเตอร์บอททันที
sudo bash /home/sx/rakazo/infra/compose/restrict-computer-egress.sh

# 2) สร้าง systemd service เพื่อให้กฎ egress กลับมาอัตโนมัติทุกครั้งหลังรีบูตเครื่อง
sudo tee /etc/systemd/system/feej-computer-egress.service >/dev/null <<'EOF'
[Unit]
Description=FeeJ computer sandbox egress firewall rules
After=docker.service network-online.target
Wants=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/bin/bash /home/sx/rakazo/infra/compose/restrict-computer-egress.sh

[Install]
WantedBy=multi-user.target
EOF
sudo chmod 644 /etc/systemd/system/feej-computer-egress.service
sudo systemctl daemon-reload
sudo systemctl enable --now feej-computer-egress.service
```

*(ตัวเลือกแนะนำถ้าจะรันบอทจำนวนมากบนเครื่องแยก: สามารถเพิ่ม `"default-address-pools": [{"base": "10.200.0.0/16", "size": 24}]` ลงใน `/etc/docker/daemon.json` ได้ IP วงย่อยเพิ่มอีก 256 วง — ทำเฉพาะก่อนเริ่มสร้างคอนเทนเนอร์แล้ว `sudo systemctl restart docker`)*

### 5.3 คำสั่งตรวจความเรียบร้อย
```bash
systemctl is-active feej-computer-egress.service
sudo iptables -S DOCKER-USER | head -n 30
```
**ผลลัพธ์ที่ถูกต้อง:** `feej-computer-egress.service` เป็น `active` และ `DOCKER-USER` มีกฎกรอง `rakazo` computer bridges

### 5.4 กรณีผิดพลาด & คำสั่งแก้ไข
- หาก `restrict-computer-egress.sh` แจ้ง error ให้ตรวจ `sudo bash -x /home/sx/rakazo/infra/compose/restrict-computer-egress.sh 2>&1 | tail -n 30` และตรวจว่า `iptables` / `nftables` ติดตั้งครบ (`sudo apt-get install -y iptables nftables`)

---

## ส่วนที่ 6: เปิดระบบครั้งแรกบนเครื่องใหม่เอี่ยม (`postgres` → `data-init` → `migrate` x2 → เปิดบริการครบ + Cloudflare DNS)

### 6.1 คำอธิบาย
- การเปิดระบบครั้งแรกต้องทำตามลำดับทีละขั้น ห้ามรัน `docker compose up -d` ทีเดียวโดยไม่เช็ก `migrate` ก่อน เพราะ `api` และ `worker` ต้องเชื่อมต่อด้วย role `rakazo_app` ซึ่งถูกสร้างและตั้งรหัสผ่านโดย `migrate`
- ต้องรัน `migrate` **2 รอบติดกัน** เพื่อยืนยันว่า Prisma `533` migrations + Graphile Worker schema + `Runtime login is ready` ทำงานซ้ำแบบ idempotent ได้ 100%

### 6.2 ขั้นที่ 1: ใส่ API Key ของ AI Provider (ถ้าต้องการใช้งานบอททันที)
เปิดไฟล์ `/home/sx/rakazo/.env` แล้วใส่ค่าจริงในบรรทัด `OPENROUTER_API_KEY=` / `ANTHROPIC_API_KEY=` / `OPENAI_API_KEY=` หรือ `RAKAZO_DEPLOYMENT_GATEWAY=` แล้วบันทึก (คงสิทธิ์ `chmod 600` ไว้เสมอ):
```bash
nano /home/sx/rakazo/.env
chmod 600 /home/sx/rakazo/.env
```

### 6.3 ขั้นที่ 2: เปิด `postgres` → `data-init` → รัน `migrate` 2 รอบ → เปิดทุกบริการ
```bash
# สร้างฟังก์ชันช่วยเรียก docker compose พร้อมไฟล์ครบทั้ง 4 ชั้น
feej_compose() {
  docker compose -p compose \
    --env-file /home/sx/rakazo/.env \
    -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml \
    -f /home/sx/rakazo/infra/compose/docker-compose.prod.docker.yml \
    -f /home/sx/.config/rakazo/compose.local.yml \
    -f /home/sx/.config/rakazo/compose.feej-live.yml \
    "$@"
}

# 1) เปิด PostgreSQL 18 และรอจน healthy
feej_compose up -d --wait postgres

# 2) รัน data-init ปรับสิทธิ์ Volume compose_appdata เป็น 1000:1000
feej_compose run --rm --no-deps data-init

# 3) รัน migrate รอบที่ 1 (สร้าง schema + Graphile queue + role rakazo_app)
feej_compose run --rm -T --no-deps --pull never migrate | tee /home/sx/rakazo/live/init-migrate-1.log
grep -E 'All migrations have been successfully applied|Runtime login is ready' /home/sx/rakazo/live/init-migrate-1.log

# 4) รัน migrate รอบที่ 2 ยืนยัน idempotency (ต้องเร็วและไม่มี error)
feej_compose run --rm -T --no-deps --pull never migrate | tee /home/sx/rakazo/live/init-migrate-2.log
grep -E 'All migrations have been successfully applied|Runtime login is ready' /home/sx/rakazo/live/init-migrate-2.log

# 5) เปิดบริการทั้งหมดโดยห้ามดึง image ใหม่หรือ build บนเครื่อง Production (--pull never --no-build)
feej_compose up -d --no-build --pull never --no-deps supervisor
sleep 5
feej_compose up -d --no-build --pull never --no-deps web api worker caddy
```

### 6.4 ขั้นที่ 3: ตั้งค่า Cloudflare DNS ให้ชี้มาเครื่องใหม่ (`Proxied = ON`)
- ใน Cloudflare Dashboard (หรือผ่านสคริปต์ API ด้านล่างหากมี `~/.config/cloudflared/route-api.token`):
  - สร้าง/แก้ระเบียน **`A`** ชื่อ `bot.feejay.tech` (หรือโดเมนใน `RAKAZO_HOST`) ชี้ไปยัง IP ของเครื่องใหม่ โดย **เปิด Proxy สีส้ม (`Proxied = true`)** (สำคัญมาก เพราะ `Caddyfile.cloudflare` บล็อกการเข้าตรงที่ไม่ผ่าน IP ของ Cloudflare!)
  - ตั้ง Cloudflare SSL/TLS Encryption Mode เป็น **`Full`** (หรือ `Full (Strict)` เมื่อติดตั้ง Origin CA / ACME TLS สำเร็จ)

```bash
# ตัวอย่างสคริปต์อัปเดต/ตรวจ DNS A Record ผ่าน Cloudflare API (อ่าน token จากไฟล์โดยไม่พิมพ์ค่าออกจอ)
NEW_SERVER_IP="203.0.113.10"      # <-- แก้เป็น IP เครื่องใหม่
CF_ZONE="feejay.tech"             # <-- แก้เป็นโซนโดเมนจริง
CF_RECORD="bot.feejay.tech"       # <-- แก้เป็นโดเมนเต็มของ FeeJ
TOKEN_FILE="/home/sx/.config/cloudflared/route-api.token"

[[ "$NEW_SERVER_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "กรุณาใส่ IP จริงใน NEW_SERVER_IP"; exit 1; }
[ -s "$TOKEN_FILE" ] || { echo "ไม่พบไฟล์ token: $TOKEN_FILE (ตั้งผ่าน Cloudflare Dashboard แทนได้)"; exit 1; }

CF_TOKEN="$(tr -d '\r\n' < "$TOKEN_FILE")"
ZONE_ID="$(curl -fsS -H "Authorization: Bearer ${CF_TOKEN}" \
  "https://api.cloudflare.com/client/v4/zones?name=${CF_ZONE}" | jq -r '.result[0].id')"
REC_ID="$(curl -fsS -H "Authorization: Bearer ${CF_TOKEN}" \
  "https://api.cloudflare.com/client/v4/zones/${ZONE_ID}/dns_records?type=A&name=${CF_RECORD}" | jq -r '.result[0].id // empty')"

if [ -n "$REC_ID" ]; then
  curl -fsS -X PATCH \
    -H "Authorization: Bearer ${CF_TOKEN}" -H "Content-Type: application/json" \
    "https://api.cloudflare.com/client/v4/zones/${ZONE_ID}/dns_records/${REC_ID}" \
    --data "{\"type\":\"A\",\"name\":\"${CF_RECORD}\",\"content\":\"${NEW_SERVER_IP}\",\"ttl\":60,\"proxied\":true}" \
    | jq '{success, name: .result.name, content: .result.content, proxied: .result.proxied}'
else
  curl -fsS -X POST \
    -H "Authorization: Bearer ${CF_TOKEN}" -H "Content-Type: application/json" \
    "https://api.cloudflare.com/client/v4/zones/${ZONE_ID}/dns_records" \
    --data "{\"type\":\"A\",\"name\":\"${CF_RECORD}\",\"content\":\"${NEW_SERVER_IP}\",\"ttl\":60,\"proxied\":true}" \
    | jq '{success, name: .result.name, content: .result.content, proxied: .result.proxied}'
fi
unset CF_TOKEN
```

### 6.5 ขั้นที่ 4: สมัครบัญชีแอดมินคนแรก แล้วปิดการสมัครสาธารณะ (`SIGNUPS_ENABLED=false`)
1. เปิด `https://bot.feejay.tech` ในเบราว์เซอร์ สมัครบัญชีผู้ดูแลระบบคนแรกให้เรียบร้อย
2. หลังสร้างบัญชีเจ้าของเสร็จ **ต้องปิดการสมัครอิสระทันที** เพื่อไม่ให้คนนอกเข้ามาสมัครใช้เครดิต AI:
```bash
sed -i 's/^SIGNUPS_ENABLED=true$/SIGNUPS_ENABLED=false/' /home/sx/rakazo/.env
chmod 600 /home/sx/rakazo/.env
docker compose -p compose \
  --env-file /home/sx/rakazo/.env \
  -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml \
  -f /home/sx/rakazo/infra/compose/docker-compose.prod.docker.yml \
  -f /home/sx/.config/rakazo/compose.local.yml \
  -f /home/sx/.config/rakazo/compose.feej-live.yml \
  up -d --no-build --pull never --no-deps api
```

### 6.6 คำสั่งตรวจความเรียบร้อย
```bash
docker ps --filter label=com.docker.compose.project=compose --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
docker exec compose-api-1 curl -fsS http://127.0.0.1:3100/health || docker exec "$(docker ps -qf label=com.docker.compose.service=api | head -n 1)" curl -fsS http://127.0.0.1:3100/health
FEEJ_HOST="$(sed -n 's/^RAKAZO_HOST=//p' /home/sx/rakazo/.env | tail -n 1 | tr -d '"\r')"
curl -fsS -m 15 "https://${FEEJ_HOST}/health" && echo " -> PUBLIC HTTPS OK"
```

### 6.7 กรณีผิดพลาด & คำสั่งแก้ไข
- **อาการ 1: `api` หรือ `worker` รีสตาร์ตวนลูปหลังเปิด**
  ```bash
  API_CID="$(docker ps -aqf label=com.docker.compose.project=compose -f label=com.docker.compose.service=api | head -n 1)"
  docker logs --tail 60 "$API_CID"
  ```
- **อาการ 2: `migrate` ฟ้อง `password authentication failed for user "rakazo"`**
  เกิดจาก Volume `compose_postgres` เคยถูก init ด้วยรหัสผ่านเก่าใน `.env` ก่อนหน้า หากเป็นเครื่องใหม่ที่ยังไม่มีข้อมูลจริงให้ล้างเฉพาะ volume DB แล้วเริ่มใหม่:
  ```bash
  docker compose -p compose --env-file /home/sx/rakazo/.env -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml stop postgres
  docker compose -p compose --env-file /home/sx/rakazo/.env -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml rm -f postgres
  docker volume rm compose_postgres compose_pgdata
  bash /home/sx/rakazo/init-feej-docker.sh
  ```

---

## ส่วนที่ 7: วิธีย้ายข้อมูล FeeJ เดิมจากเครื่อง `main` (`bot.feejay.tech`) มาเครื่องใหม่แบบครบ 100%

### 7.1 คำอธิบาย (4 ชิ้นที่ต้องย้ายมาพร้อมกัน ห้ามขาดแม้แต่ชิ้นเดียว)
1. **`/home/sx/rakazo/.env` เดิม** (เก็บ `ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD`, `POSTGRES_APP_PASSWORD`, AI keys และ Webhook secrets เดิมครบทุกตัว — **ห้ามสุ่มทับ!**)
2. **`/home/sx/.config/rakazo/` เดิม** (`brand-20261202-drive`, `theme`, `compose.local.yml`, `compose.feej-1230.yml`, `Caddyfile.cloudflare`)
3. **Docker Volumes `compose_appdata` และ `compose_webassets`** (ไฟล์ workspace/home ของบอทและ asset เก่าทั้งหมด)
4. **PostgreSQL 18 Dump จาก `compose-postgres-1`** (ดึงหลัง Fencing หยุดตัวเขียนบน `main` เดิมแล้ว → Restore เข้า `compose-postgres-1` บนเครื่องใหม่ → รัน `migrate` เพื่อให้ `rakazo_app` role และ RLS grants พร้อมทำงานทันที!)

### 7.2 ขั้นที่ 1: เตรียมเครื่องใหม่และซิงก์ส่วนที่ไม่ใช่ฐานข้อมูลก่อน (ทำล่วงหน้าได้โดย `main` เดิมไม่ดับ!)
*(ต้องตั้ง SSH alias `old-main` ชี้ไป `172.104.183.60:2690` ตาม `PRE-INSTALL.md` ส่วนที่ 8.2 เรียบร้อยแล้ว)*
```bash
# รันบนเครื่องใหม่ในฐานะ sx
# 1) คัดลอก .env เดิม (ล็อกสิทธิ์ 600 ทันที)
scp -p old-main:/home/sx/rakazo/.env /home/sx/rakazo/.env
chown sx:sx /home/sx/rakazo/.env
chmod 600 /home/sx/rakazo/.env

# 2) ซิงก์ /home/sx/.config/rakazo/ (ธีม, ไอคอนแบรนด์ 10 ไฟล์, overlay, Caddyfile)
rsync -aH --numeric-ids --bwlimit=30000 \
  old-main:/home/sx/.config/rakazo/ /home/sx/.config/rakazo/
chmod 600 /home/sx/.config/rakazo/compose.feej-*.yml 2>/dev/null || true

# 3) ซิงก์ Volume compose_appdata และ compose_webassets แบบอ่านอย่างเดียว (:ro) บน old-main
ssh old-main 'docker run --rm -v compose_appdata:/src:ro alpine tar -C /src -cf - .' \
  | docker run --rm -i -v compose_appdata:/dst alpine tar -C /dst -xf -

ssh old-main 'docker run --rm -v compose_webassets:/src:ro alpine tar -C /src -cf - .' \
  | docker run --rm -i -v compose_webassets:/dst alpine tar -C /dst -xf -
```

### 7.3 ขั้นที่ 2: ช่วง Cutover จริง — Fencing `main` เดิม → Dump DB สุดท้าย → Restore → เปิดเครื่องใหม่
```bash
# ขั้น A (รันบน main เดิมเมื่อเริ่มหน้าต่างย้าย): หยุดตัวเขียน FeeJ เท่านั้น (ไม่หยุด postgres และไม่หยุด caddy ที่แชร์กับเว็บอื่น!)
# docker stop $(docker ps -q --filter label=com.docker.compose.project=compose --filter label=com.docker.compose.service=worker)
# docker stop $(docker ps -q --filter label=com.docker.compose.project=compose --filter label=com.docker.compose.service=api)
# docker stop $(docker ps -q --filter label=com.docker.compose.project=compose --filter label=com.docker.compose.service=supervisor)
# docker stop $(docker ps -q --filter label=com.docker.compose.project=compose --filter label=com.docker.compose.service=web)

# ขั้น B (รันบนเครื่องใหม่ในฐานะ sx): ดึง Final Dump ของ FeeJ Postgres 18 + ซิงก์ appdata รอบเก็บตก
MIG_DIR="/home/sx/rakazo/live/migration-$(date +%Y%m%d%H%M)"
install -d -m 700 "$MIG_DIR"

ssh -o BatchMode=yes old-main \
  'docker exec -i compose-postgres-1 sh -c "pg_dump -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Fc"' \
  > "${MIG_DIR}/feej-final.dump"
chmod 600 "${MIG_DIR}/feej-final.dump"

# ตรวจ header PGDMP และรายการตารางในไฟล์ dump
[ "$(head -c 5 "${MIG_DIR}/feej-final.dump")" = "PGDMP" ] || { echo "ERROR: ไฟล์ dump เสีย!"; exit 1; }
pg_restore -l "${MIG_DIR}/feej-final.dump" | grep -c 'TABLE DATA'
sha256sum "${MIG_DIR}/feej-final.dump" > "${MIG_DIR}/feej-final.dump.sha256"

# ซิงก์ delta สุดท้ายของ compose_appdata หลังหยุด worker บน old-main แล้ว
ssh old-main 'docker run --rm -v compose_appdata:/src:ro alpine tar -C /src -cf - .' \
  | docker run --rm -i -v compose_appdata:/dst alpine tar -C /dst -xf -

# ขั้น C: เปิด postgres + data-init บนเครื่องใหม่แล้ว Restore DB
feej_compose() {
  docker compose -p compose \
    --env-file /home/sx/rakazo/.env \
    -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml \
    -f /home/sx/rakazo/infra/compose/docker-compose.prod.docker.yml \
    -f /home/sx/.config/rakazo/compose.local.yml \
    -f /home/sx/.config/rakazo/compose.feej-live.yml \
    "$@"
}

feej_compose up -d --wait postgres
feej_compose run --rm --no-deps data-init

PG_CID="$(feej_compose ps -q postgres)"
docker exec -i "$PG_CID" sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges' \
  < "${MIG_DIR}/feej-final.dump"

# ขั้น D: รัน migrate เพื่อสร้าง/อัปเดตสิทธิ์ runtime role rakazo_app บนฐานที่เพิ่ง restore
feej_compose run --rm -T --no-deps --pull never migrate | tee "${MIG_DIR}/migrate.log"
grep -E 'All migrations have been successfully applied|Runtime login is ready' "${MIG_DIR}/migrate.log"

# ขั้น E: เปิด supervisor -> web -> api -> worker -> caddy บนเครื่องใหม่
feej_compose up -d --no-build --pull never --no-deps supervisor
sleep 5
feej_compose up -d --no-build --pull never --no-deps web api worker caddy
```
*(หลังเปิดเสร็จ ให้รันสคริปต์สลับ DNS ในส่วนที่ 6.4 และรัน `bash /home/sx/rakazo/check-feej-install.sh` ในส่วนที่ 9)*

### 7.4 คำสั่งตรวจความสมบูรณ์หลังย้ายข้อมูล
```bash
# เทียบจำนวนผู้ใช้และบอทบนเครื่องใหม่ (อ่านอย่างเดียว)
PG_CID="$(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service=postgres | head -n 1)"
docker exec -i "$PG_CID" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "BEGIN READ ONLY; SELECT count(*) AS users FROM \"User\"; SELECT count(*) AS bots FROM \"Bot\"; COMMIT;"'
```

### 7.5 กรณีผิดพลาด & แผนย้อนกลับ
- หากพบปัญหาหลังเปิดเครื่องใหม่ ให้หยุด `worker`/`api` บนเครื่องใหม่ทันที → ชี้ DNS กลับ IP เดิม → สั่ง `docker start` คอนเทนเนอร์ `web`/`supervisor`/`api`/`worker` บน `main` เดิมกลับคืน (ข้อมูลบน `main` เดิมยังไม่ถูกลบ!)

---

## ส่วนที่ 8: ขั้นตอนอัปเดตรุ่นถัดไปแบบ Zero-Downtime Rolling Release (`release-feej.sh` + Rollback)

### 8.1 คำอธิบาย
ใน repository `kevXd3v/FeeJBot` เราบรรจุสคริปต์ **`infra/compose/release-feej.sh`** (รุ่นที่ผ่านการซ้อม Lab `0/255` refused และไม่ทำแชทหลุดแม้แต่รอบเดียว) ไว้ให้แล้ว โดยจะ:
- ตรวจ `SHA256SUMS` และเทียบ `IMAGE_IDS` กับอิมเมจที่โหลดจริงทุกขั้น
- รัน `dump` ฐานข้อมูลก่อน `migrate` เสมอ และถือ destructive migrations เก็บไว้ไม่ลบคอลัมน์เก่าที่รุ่นเดิมยังใช้
- สร้างคอนเทนเนอร์รุ่นใหม่ **ข้างรุ่นเดิม** (`beside`), รอ `healthy` + ตรวจ public `/health` ผ่านก่อน จึงส่ง `SIGUSR2` ให้ `api` เดิม drain แชทให้จบ และ `SIGTERM` ให้ `worker` เดิมทำงานค้างให้จบ (และเก็บคอนเทนเนอร์รุ่นเดิมไว้แบบ stopped สำหรับย้อนกลับทันที!)

### 8.2 คำสั่งอัปเดตเมื่อมีรุ่นใหม่ (รันทีละบรรทัด หยุดทันทีหากขั้นใดไม่ผ่าน)
```bash
set -Eeuo pipefail
cd /home/sx/rakazo/live
cp -f /home/sx/rakazo/infra/compose/release-feej.sh /home/sx/rakazo/live/release.sh
chmod 700 /home/sx/rakazo/live/release.sh

# ตรวจให้แน่ใจว่ามีไฟล์ compose.feej-1228.yml (รุ่นเดิม) และ compose.feej-1230.yml (รุ่นใหม่) + IMAGE_IDS + SHA256SUMS
export IMAGE_IDS_FILE="$PWD/IMAGE_IDS"
export RAKAZO_ARCHIVE_ROOT="$PWD"

sha256sum -c SHA256SUMS
bash release.sh load
bash release.sh preflight
bash release.sh dump
sha256sum -c prerelease.dump.sha256
bash release.sh migrate
bash release.sh web
bash release.sh supervisor
bash release.sh api
bash release.sh worker
bash release.sh verify
bash release.sh status
```

### 8.3 คำสั่งย้อนกลับแบบไม่ดับ (Rollback — ไม่ต้องย้อน DB)
```bash
cd /home/sx/rakazo/live
export IMAGE_IDS_FILE="$PWD/IMAGE_IDS"
bash release.sh back
bash release.sh status
```

---

## ส่วนที่ 9: Master Verification Script — สคริปต์คำสั่งเดียวตรวจความเรียบร้อยของ FeeJ ทั้งหมด (`/home/sx/rakazo/check-feej-install.sh`)

### 9.1 คำอธิบาย
สคริปต์นี้ตรวจทุกส่วนของ FeeJ บนเครื่องใหม่ในคำสั่งเดียว: สิทธิ์ `.env` และความครบของคีย์ความลับ, ไฟล์แบรนด์ 10 ไฟล์ (ต้องเป็นไฟล์จริงไม่โดน Docker สร้างเป็นโฟลเดอร์), Docker Networks 4 วง (`compose_data` ต้อง `internal=true`), Volumes 7 ตัว, อิมเมจตรง `IMAGE_IDS`, คอนเทนเนอร์หลักทั้ง 6 ตัว `running` + `healthy` + `RestartCount=0`, การตั้งค่า `RUN_DRAIN_ENABLED=true` / `SIGUSR2`, กฎ `feej-computer-egress.service`, และ health endpoint ทั้งภายในและสาธารณะ

### 9.2 คำสั่งสร้างและรันสคริปต์ตรวจสอบ (รันบนเครื่องใหม่ในฐานะ `sx`)
```bash
cat > /home/sx/rakazo/check-feej-install.sh <<'EOF'
#!/usr/bin/env bash
set -u

PASS=0
FAIL=0
WARN=0

ok()   { PASS=$((PASS+1)); printf '[PASS] %s\n' "$1"; }
fail() { FAIL=$((FAIL+1)); printf '[FAIL] %s\n' "$1"; }
warn() { WARN=$((WARN+1)); printf '[WARN] %s\n' "$1"; }

echo "================================================================"
echo " FeeJ (Rakazo v0.49.0) Installation Verification"
echo " Date: $(date '+%F %T %Z') | Host: $(hostname)"
echo "================================================================"

echo "--- [1] Files, Permissions & .env Sanity (No Secrets Printed) ---"
if [ "$(stat -c '%a %U:%G' /home/sx/rakazo/.env 2>/dev/null)" = "600 sx:sx" ]; then
  ok "/home/sx/rakazo/.env permission is 600 sx:sx"
else
  fail "/home/sx/rakazo/.env missing or wrong permission ($(stat -c '%a %U:%G' /home/sx/rakazo/.env 2>/dev/null || echo MISSING))"
fi

for key in RAKAZO_HOST POSTGRES_PASSWORD POSTGRES_APP_PASSWORD BETTER_AUTH_SECRET ENCRYPTION_KEY SANDBOX_SUPERVISOR_TOKEN SCREEN_PROXY_SECRET; do
  val="$(sed -n "s/^${key}=//p" /home/sx/rakazo/.env 2>/dev/null | tail -n 1 | tr -d '"\r')"
  if [ -n "$val" ] && [[ "$val" != replace-with-* ]] && [[ "$val" != REPLACE_WITH_* ]]; then
    ok ".env key ${key} is set"
  else
    fail ".env key ${key} is empty or still placeholder"
  fi
done

ENC_LEN="$(sed -n 's/^ENCRYPTION_KEY=//p' /home/sx/rakazo/.env 2>/dev/null | tail -n 1 | tr -d '"\r' | wc -c)"
if [ "$ENC_LEN" -ge 64 ]; then
  ok "ENCRYPTION_KEY length >= 64 hex chars"
else
  fail "ENCRYPTION_KEY too short (must be 64 hex chars)"
fi

if grep -q '^SIGNUPS_ENABLED=false$' /home/sx/rakazo/.env 2>/dev/null; then
  ok "SIGNUPS_ENABLED=false (public signup locked)"
else
  warn "SIGNUPS_ENABLED is still true (set false after creating first admin account)"
fi

echo "--- [2] Brand Icons (Must be Regular Files, Not Directories) ---"
BRAND_OK=1
for f in favicon.ico favicon.png favicon-32x32.png favicon-16x16.png apple-touch-icon.png icon-192.png icon-512.png og-image.png feej-mascot-v1.webp feej-integration-directory-v1.json; do
  if [ ! -f "/home/sx/.config/rakazo/brand-20261202-drive/${f}" ]; then
    fail "Brand asset missing or is a directory: ${f}"
    BRAND_OK=0
  fi
done
[ "$BRAND_OK" -eq 1 ] && ok "All 10 FeeJ brand files exist as regular files"

echo "--- [3] Docker Networks & Named Volumes ---"
for n in compose_app compose_edge compose_control compose_data; do
  lbl="$(docker network inspect "$n" --format '{{index .Labels "com.docker.compose.project"}}' 2>/dev/null || echo MISSING)"
  if [ "$lbl" = "compose" ]; then
    ok "Network ${n} has project=compose label"
  else
    fail "Network ${n} missing or bad label (${lbl})"
  fi
done
if [ "$(docker network inspect compose_data --format '{{.Internal}}' 2>/dev/null)" = "true" ]; then
  ok "Network compose_data is internal=true (DB isolated from internet)"
else
  fail "Network compose_data is NOT internal=true"
fi
for v in compose_postgres compose_pgdata compose_appdata compose_ingress compose_webassets compose_caddydata compose_caddyconfig; do
  if docker volume inspect "$v" >/dev/null 2>&1; then
    ok "Volume ${v} exists"
  else
    fail "Volume ${v} missing"
  fi
done

echo "--- [4] Running Containers, Health & Drain Readiness ---"
for svc in postgres supervisor web api worker caddy; do
  cid="$(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service="${svc}" | head -n 1)"
  if [ -z "$cid" ]; then
    fail "Service ${svc} has no running container"
    continue
  fi
  st="$(docker inspect --format '{{.RestartCount}} {{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' "$cid")"
  case "$st" in
    "0 running healthy"|"0 running") ok "Service ${svc} (${cid:0:12}) -> ${st}" ;;
    *) fail "Service ${svc} (${cid:0:12}) unhealthy -> ${st}" ;;
  esac
done

API_CID="$(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service=api | head -n 1)"
WORKER_CID="$(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service=worker | head -n 1)"
if [ -n "$API_CID" ] && [ "$(docker inspect --format '{{index .Config.Labels "org.rakazo.run-drain-signal"}}' "$API_CID")" = "SIGUSR2" ]; then
  ok "API advertises SIGUSR2 graceful drain"
else
  fail "API missing SIGUSR2 drain label"
fi
if [ -n "$WORKER_CID" ] && docker exec "$WORKER_CID" node -e 'process.exit(process.env.RUN_DRAIN_ENABLED === "true" ? 0 : 1)' >/dev/null 2>&1; then
  ok "Worker has RUN_DRAIN_ENABLED=true"
else
  fail "Worker missing RUN_DRAIN_ENABLED=true (risk of duplicate jobs during upgrade!)"
fi

echo "--- [5] Egress Firewall & Endpoints ---"
if systemctl is-active feej-computer-egress.service >/dev/null 2>&1; then
  ok "feej-computer-egress.service active"
else
  warn "feej-computer-egress.service not active (run section 5)"
fi
if [ -n "$API_CID" ] && docker exec "$API_CID" node -e "fetch('http://127.0.0.1:3100/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
  ok "Internal API http://127.0.0.1:3100/health -> 200"
else
  fail "Internal API /health check failed"
fi

FEEJ_HOST="$(sed -n 's/^RAKAZO_HOST=//p' /home/sx/rakazo/.env 2>/dev/null | tail -n 1 | tr -d '"\r')"
if [ -n "$FEEJ_HOST" ] && curl -fsS -m 15 "https://${FEEJ_HOST}/health" >/dev/null 2>&1; then
  ok "Public HTTPS https://${FEEJ_HOST}/health -> 200"
else
  warn "Public HTTPS https://${FEEJ_HOST}/health failed (check Cloudflare DNS Proxied=ON & SSL mode)"
fi

echo "================================================================"
printf 'SUMMARY: PASS=%d  FAIL=%d  WARN=%d\n' "$PASS" "$FAIL" "$WARN"
echo "================================================================"
[ "$FAIL" -eq 0 ]
EOF
chmod 750 /home/sx/rakazo/check-feej-install.sh
bash /home/sx/rakazo/check-feej-install.sh
```

---

## ส่วนที่ 10: รวมกรณีผิดพลาดทั้งหมด & คำสั่งแก้ปัญหา/กู้คืน (Troubleshooting)

### 10.1 `compose-web` พังด้วย `EISDIR: illegal operation on a directory, open '/app/apps/web/dist/favicon.ico'`
**สาเหตุ:** สั่ง `docker compose up` ก่อนสร้างไฟล์ใน `/home/sx/.config/rakazo/brand-20261202-drive/` ทำให้ Docker แอบสร้างโฟลเดอร์เปล่าชื่อ `favicon.ico` แทนไฟล์
**คำสั่งแก้:**
```bash
docker stop $(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service=web) 2>/dev/null || true
# ลบเฉพาะโฟลเดอร์ปลอมที่ Docker แอบสร้าง
find /home/sx/.config/rakazo/brand-20261202-drive -mindepth 1 -maxdepth 1 -type d -exec sudo rm -rf {} +
# จากนั้นกลับไปรันส่วนที่ 4.3 เพื่อวางไฟล์จริงครบทั้ง 10 ตัว แล้วค่อยเปิด web ใหม่
```

### 10.2 `permission denied for table deployment_settings` หรือ `role "rakazo_app" does not exist` หลัง Restore DB
**สาเหตุ:** ไฟล์ `pg_dump` ไม่ได้รวม global role `rakazo_app` หรือสิทธิ์ RLS grants
**คำสั่งแก้:** รัน `migrate` 1 ครั้ง สคริปต์ของ FeeJ จะสร้าง role `rakazo_app` และซิงก์รหัสผ่านจาก `POSTGRES_APP_PASSWORD` ให้อัตโนมัติ:
```bash
docker compose -p compose --env-file /home/sx/rakazo/.env \
  -f /home/sx/rakazo/infra/compose/docker-compose.prod.yml \
  -f /home/sx/rakazo/infra/compose/docker-compose.prod.docker.yml \
  -f /home/sx/.config/rakazo/compose.local.yml \
  -f /home/sx/.config/rakazo/compose.feej-live.yml \
  run --rm -T --no-deps --pull never migrate
```

### 10.3 `migrate` ฟ้อง `relation "jobs" already exists` ใน schema `graphile_worker`
**สาเหตุ:** Restore dump เก่าที่มี schema `graphile_worker` ค้างแต่ไม่มีตารางประวัติ `graphile_worker.migrations`
**คำสั่งแก้:** ตรวจตารางใน schema `graphile_worker` (อ่านอย่างเดียวก่อน):
```bash
PG_CID="$(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service=postgres | head -n 1)"
docker exec -i "$PG_CID" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\dt graphile_worker.*"'
```
*(หากเป็นการ restore บนเครื่องใหม่ที่ยังไม่มีงานค้าง ให้แน่ใจว่าใช้ `pg_dump -Fc` แบบเต็มทั้งฐานรวม schema `graphile_worker` จากส่วนที่ 7.3)*

### 10.4 ถอดรหัส API Key หรือข้อความเก่าไม่ได้หลังย้ายเครื่อง (`Decryption failed` / `Unsupported state or unable to authenticate data`)
**สาเหตุ:** ค่า `ENCRYPTION_KEY` (หรือ `ENCRYPTION_MASTER_KEYS`) ใน `/home/sx/rakazo/.env` ของเครื่องใหม่ไม่ตรงกับเครื่อง `main` เดิม
**คำสั่งแก้:** คัดลอก `ENCRYPTION_KEY` เดิมจาก `main` มาใส่ใน `/home/sx/rakazo/.env` (`chmod 600`) แล้วรีสตาร์ต `api` และ `worker`

### 10.5 ตู้คอมพิวเตอร์บอทเปิดไม่ขึ้น (`all predefined address pools have been fully subnetted` หรือ `supervisor` ตอบ `401`)
**คำสั่งตรวจและแก้:**
```bash
# 1) ตรวจว่า SANDBOX_SUPERVISOR_TOKEN ใน api, worker, supervisor ตรงกัน และ supervisor ตอบ healthy
SUP_CID="$(docker ps -qf label=com.docker.compose.project=compose -f label=com.docker.compose.service=supervisor | head -n 1)"
docker logs --tail 50 "$SUP_CID"
docker exec "$SUP_CID" node -e "fetch('http://127.0.0.1:7091/health').then(r=>console.log(r.status))"

# 2) ตรวจจำนวน bridge network ที่ค้างจากบอทเก่าที่ปิดไปแล้ว
docker network ls --filter name=rakazo-computer- | wc -l
```

### 10.6 เข้าผ่าน IP เครื่องตรงๆ แล้วโดนตัด connection หรือ Cloudflare ขึ้น `521` / `525`
- **เข้าด้วย IP ตรงแล้วโดนตัด:** เป็น **การทำงานที่ถูกต้อง** ของบล็อก `cloudflare_only` (`abort @direct_origin`) ใน `Caddyfile.cloudflare` เพื่อกันคนยิงข้าม Cloudflare เข้า origin ตรงๆ — ต้องเข้าผ่านโดเมนที่เปิด Proxy สีส้ม (`Proxied = ON`) บน Cloudflare เท่านั้น
- **Cloudflare ขึ้น `521` (Web server is down):** ตรวจ `sudo ufw status` ว่าเปิด `80/tcp`, `443/tcp`, `443/udp` แล้ว และ `compose-caddy-1` รันอยู่ (`docker logs --tail 50 compose-caddy-1`)
- **Cloudflare ขึ้น `525` (SSL Handshake Failed):** ตรวจว่า Caddy ออกใบรับรอง TLS สำเร็จหรือยัง (`docker logs --tail 80 compose-caddy-1 | grep -iE 'tls|acme|cert|error'`) และตรวจ Cloudflare SSL/TLS Mode (`Full` vs `Full (Strict)`)
