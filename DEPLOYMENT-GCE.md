# 🚀 Deploy Discord Bot to Google Compute Engine (24/7)

This guide will help you deploy your Discord bot to Google Compute Engine to run 24/7 using PM2 process manager.

## 📋 Prerequisites

1. **Google Cloud Platform Account**
   - Create account at: https://cloud.google.com
   - Free tier includes: 1 e2-micro instance (750 hours/month)

2. **Google Cloud CLI (`gcloud`)**
   - Install from: https://cloud.google.com/sdk/docs/install
   - Or use Cloud Shell (built-in terminal in GCP Console)

3. **GCP Project**
   - Create a project in GCP Console
   - Enable Compute Engine API

## 🎯 Quick Start (Automated Deployment)

### Step 1: Set Environment Variables

```bash
export GCP_PROJECT_ID="your-project-id"
export GCE_INSTANCE_NAME="discord-bot-vm"
export GCE_ZONE="us-central1-a"
export GCE_MACHINE_TYPE="e2-micro"
```

### Step 2: Authenticate with Google Cloud

```bash
gcloud auth login
gcloud config set project $GCP_PROJECT_ID
```

### Step 3: Build Your Project

```bash
npm install
npm run build
```

### Step 4: Run Deployment Script

```bash
./deploy-gce.sh
```

The script will:
- Create a VM instance on Google Compute Engine
- Install Node.js 20 and PM2
- Upload your bot code (source + build, no node_modules)
- Install production dependencies on VM (native modules compiled for Ubuntu)
- Configure PM2 to run on startup
- Set up firewall rules
- Start your bot

### Step 5: Add Environment Variables

After deployment, upload your `.env` file:

```bash
gcloud compute scp .env discord-bot-vm:~/discord-bot/ --zone=us-central1-a
```

Then restart the bot:

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='cd ~/discord-bot && pm2 restart discord-bot'
```

## 🔧 Manual Deployment (Step by Step)

If you prefer to deploy manually:

### 1. Create VM Instance

```bash
gcloud compute instances create discord-bot-vm \
  --zone=us-central1-a \
  --machine-type=e2-micro \
  --image-family=ubuntu-2204-lts \
  --image-project=ubuntu-os-cloud \
  --boot-disk-size=10GB \
  --tags=http-server,discord-bot
```

### 2. SSH into VM

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a
```

### 3. Install Node.js on VM

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs git build-essential
node --version
npm --version
```

### 4. Clone or Upload Your Code

**Option A: From GitHub**
```bash
git clone https://github.com/yourusername/your-repo.git discord-bot
cd discord-bot
npm install
npm run build
```

**Option B: Upload from Local**
```bash
# From your local machine (build first)
npm run build

# Upload only source files (NOT node_modules)
gcloud compute scp --recurse ./dist discord-bot-vm:~/discord-bot/ --zone=us-central1-a
gcloud compute scp package.json package-lock.json ecosystem.config.js discord-bot-vm:~/discord-bot/ --zone=us-central1-a

# SSH and install dependencies on VM
gcloud compute ssh discord-bot-vm --zone=us-central1-a
cd ~/discord-bot
npm ci --production
```

> **Important**: Always install dependencies on the VM, not locally. The bot uses native modules (canvas) that must be compiled for the Ubuntu environment.

### 5. Install PM2

```bash
sudo npm install -g pm2
```

### 6. Start Bot with PM2

```bash
cd ~/discord-bot
pm2 start ecosystem.config.js
pm2 status
```

### 7. Configure Auto-Start on Reboot

```bash
pm2 startup systemd
# Copy and run the command it outputs
pm2 save
```

### 8. Create Firewall Rule

```bash
gcloud compute firewall-rules create allow-discord-bot-health \
  --allow tcp:3000 \
  --source-ranges 0.0.0.0/0 \
  --target-tags discord-bot \
  --description "Allow Discord bot health check"
```

## 📊 Managing Your Bot

### Check Status

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='pm2 status'
```

### View Logs

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='pm2 logs discord-bot'
```

### Monitor Real-Time

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='pm2 monit'
```

### Restart Bot

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='pm2 restart discord-bot'
```

### Update Bot Code

```bash
# Build locally
npm run build

# Upload new build
gcloud compute scp --recurse dist/ discord-bot-vm:~/discord-bot/ --zone=us-central1-a

# Restart
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='pm2 restart discord-bot'
```

## 🏥 Health Monitoring

Your bot includes a health check endpoint at `/health`.

### Get VM External IP

```bash
gcloud compute instances describe discord-bot-vm --zone=us-central1-a --format='get(networkInterfaces[0].accessConfigs[0].natIP)'
```

### Test Health Endpoint

```bash
curl http://YOUR_EXTERNAL_IP:3000/health
```

### Set Up UptimeRobot (Free Monitoring)

1. Go to https://uptimerobot.com
2. Create free account
3. Add new monitor:
   - Type: HTTP(s)
   - URL: `http://YOUR_EXTERNAL_IP:3000/health`
   - Interval: 5 minutes

This keeps your bot alive and alerts you if it goes down.

## 💰 Cost Estimate

- **e2-micro instance**: ~$7.50/month
  - **FREE TIER**: 1 e2-micro in us-central1, us-west1, or us-east1 (750 hours/month)
- **Network egress**: First 1GB free, then ~$0.12/GB
- **Disk**: 10GB standard persistent disk ~$0.40/month

**Total**: ~$0-8/month (free with free tier)

## 🔐 Security Best Practices

### 1. Never Commit Secrets

Make sure `.env` and credentials are in `.gitignore`:

```bash
echo ".env" >> .gitignore
echo "credentials/" >> .gitignore
```

**⚠️ CRITICAL: If you already committed credentials:**

```bash
# Remove credentials from git history
git rm --cached credentials/*.json
git commit -m "Remove credentials from git"

# Revoke and regenerate the credentials in Google Cloud Console
# Then add new credentials to .gitignore
```

### 2. Use Google Secret Manager (Advanced)

Store sensitive data in Google Secret Manager:

```bash
gcloud secrets create discord-token --data-file=-
# Paste your token, then Ctrl+D
```

Update your code to fetch from Secret Manager.

### 3. Restrict Firewall Rules

Only allow health check port (3000) and SSH:

```bash
gcloud compute firewall-rules update allow-discord-bot-health \
  --source-ranges YOUR_IP/32  # Replace with your IP
```

## 🛠️ Troubleshooting

### Bot Not Starting

```bash
# Check logs
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='pm2 logs discord-bot --lines 50'

# Check if Node.js is installed
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='node --version'

# Check if bot files exist
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='ls -la ~/discord-bot'
```

### High Memory Usage

Update `ecosystem.config.js` to limit memory:

```javascript
max_memory_restart: '300M'  // Restart if exceeds 300MB
```

### Bot Crashes on Startup

Check environment variables:

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='cat ~/discord-bot/.env'
```

### Permission Issues

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a --command='sudo chown -R $USER:$USER ~/discord-bot'
```

## 🔄 Updating Dependencies

### Update npm packages

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a

cd ~/discord-bot
npm update
npm run build
pm2 restart discord-bot
```

### Update Node.js version

```bash
gcloud compute ssh discord-bot-vm --zone=us-central1-a

curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
pm2 restart discord-bot
```

## 🗑️ Cleanup

### Delete VM Instance

```bash
gcloud compute instances delete discord-bot-vm --zone=us-central1-a
```

### Delete Firewall Rule

```bash
gcloud compute firewall-rules delete allow-discord-bot-health
```

## 📚 Useful Commands

| Task | Command |
|------|---------|
| SSH to VM | `gcloud compute ssh discord-bot-vm --zone=us-central1-a` |
| List instances | `gcloud compute instances list` |
| Stop instance | `gcloud compute instances stop discord-bot-vm --zone=us-central1-a` |
| Start instance | `gcloud compute instances start discord-bot-vm --zone=us-central1-a` |
| Get external IP | `gcloud compute instances describe discord-bot-vm --zone=us-central1-a --format='get(networkInterfaces[0].accessConfigs[0].natIP)'` |
| Upload file | `gcloud compute scp file.txt discord-bot-vm:~/ --zone=us-central1-a` |
| Download file | `gcloud compute scp discord-bot-vm:~/file.txt ./ --zone=us-central1-a` |

## 🔗 Additional Resources

- [Google Compute Engine Documentation](https://cloud.google.com/compute/docs)
- [PM2 Documentation](https://pm2.keymetrics.io/docs/usage/quick-start/)
- [Discord.js Guide](https://discordjs.guide/)
- [Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices)

## 💡 Tips

1. **Use Free Tier**: Deploy in us-central1, us-west1, or us-east1 for free e2-micro
2. **Monitor Costs**: Set up budget alerts in GCP Console
3. **Backup Config**: Keep `ecosystem.config.js` and `.env.example` in your repo
4. **Log Rotation**: PM2 automatically rotates logs, check `~/discord-bot/logs/`
5. **SSH Keys**: Add your SSH key to GCP for easier access

---

**Need Help?** Check the troubleshooting section or open an issue on GitHub.
