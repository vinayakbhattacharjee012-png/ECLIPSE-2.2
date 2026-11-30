# Hosting Eclipse 24/7 on Oracle Cloud Always Free or Google Cloud Always Free

Because Eclipse persists all data and action logs to **Supabase**, you can run it permanently on either **Oracle Cloud** or **Google Cloud** with zero data loss across restarts.

---

## Option 1: Oracle Cloud Always Free (Best Free Specs — up to 24 GB RAM)

1. **Create an Always Free VM**:
   - In Oracle Cloud Console → **Compute → Instances → Create Instance**.
   - **Image**: Ubuntu 22.04 or 24.04 Minimal/Standard.
   - **Shape**: `VM.Standard.A1.Flex` (Ampere ARM — Always Free up to 4 OCPUs / 24 GB RAM; 1 OCPU + 4 GB RAM is plenty) or `VM.Standard.E2.1.Micro` (1 GB RAM).
   - Download your SSH private key and click **Create**.
2. **Optional — Open Port 3000 (only if you want public web console access)**:
   - In your VM's **Subnet → Security List → Ingress Rules**, add TCP port `3000` (or keep it closed and access over SSH tunnel `ssh -L 3000:127.0.0.1:3000 ubuntu@<VM_IP>`).
   - Inside Ubuntu, if `ufw` or `iptables` blocks port 3000, run:
     ```bash
     sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 3000 -j ACCEPT
     sudo netfilter-persistent save
     ```
3. **Install & Launch Eclipse 24/7**:
   ```bash
   ssh -i <your-key.key> ubuntu@<ORACLE_VM_IP>
   git clone <your-repo-url> eclipse && cd eclipse
   chmod +x deploy/setup-vps.sh
   ./deploy/setup-vps.sh
   # Fill in DISCORD_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ECLIPSE_ADMIN_SECRET in .env
   nano .env
   ./deploy/setup-vps.sh
   ```
4. **Enable Auto-Start After Reboots**:
   ```bash
   pm2 startup   # copy and run the single sudo command it prints
   pm2 save
   ```

---

## Option 2: Google Cloud Always Free (`e2-micro` VM — 1 GB RAM, 24/7)

1. **Create an Always Free Compute Engine VM**:
   - In Google Cloud Console → **Compute Engine → VM instances → Create Instance**.
   - **Region** (must be one of the 3 Always Free US regions): `us-west1` (Oregon), `us-central1` (Iowa), or `us-east1` (South Carolina).
   - **Machine type**: `e2-micro` (2 vCPU shared, 1 GB RAM).
   - **Boot disk**: Ubuntu 22.04 or 24.04 LTS, **Standard persistent disk**, size **30 GB or less** (Balanced/SSD disks are billed).
   - Click **Create**.
2. **Add 1 GB Swap (recommended on 1 GB RAM `e2-micro` for smooth `npm run build`)**:
   ```bash
   sudo fallocate -l 1G /swapfile
   sudo chmod 600 /swapfile
   sudo mkswap /swapfile
   sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```
3. **Install & Launch Eclipse 24/7**:
   ```bash
   git clone <your-repo-url> eclipse && cd eclipse
   chmod +x deploy/setup-vps.sh
   ./deploy/setup-vps.sh            # or ./deploy/setup-vps.sh --bot-only for lowest RAM
   nano .env
   ./deploy/setup-vps.sh
   pm2 startup && pm2 save
   ```

---

## Optional: Run with Docker (Works on Both Oracle Cloud & Google Cloud)

```bash
docker build -t eclipse-bot .
docker run -d \
  --name eclipse \
  --restart unless-stopped \
  --env-file .env \
  -p 3000:3000 \
  eclipse-bot
```

## Verify Everything Is Running

```bash
curl http://127.0.0.1:3000/health
pm2 logs eclipse-server --lines 30
```
