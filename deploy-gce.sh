#!/bin/bash

# Google Compute Engine Deployment Script for Discord Bot
# This script creates a VM instance and deploys your Discord bot to run 24/7

set -e

echo "🚀 Google Compute Engine Deployment Script"
echo "=========================================="

# Configuration Variables
PROJECT_ID="${GCP_PROJECT_ID}"
INSTANCE_NAME="${GCE_INSTANCE_NAME:-discord-bot-vm}"
ZONE="${GCE_ZONE:-us-central1-a}"
MACHINE_TYPE="${GCE_MACHINE_TYPE:-e2-micro}"
BOOT_DISK_SIZE="${GCE_DISK_SIZE:-10GB}"

# Check if gcloud is installed
if ! command -v gcloud &> /dev/null; then
    echo "❌ Error: gcloud CLI is not installed"
    echo "Please install it from: https://cloud.google.com/sdk/docs/install"
    exit 1
fi

# Check if project ID is set
if [ -z "$PROJECT_ID" ]; then
    echo "❌ Error: GCP_PROJECT_ID environment variable is not set"
    echo "Please set it with: export GCP_PROJECT_ID=your-project-id"
    exit 1
fi

echo "📋 Configuration:"
echo "   Project ID: $PROJECT_ID"
echo "   Instance Name: $INSTANCE_NAME"
echo "   Zone: $ZONE"
echo "   Machine Type: $MACHINE_TYPE"
echo "   Disk Size: $BOOT_DISK_SIZE"
echo ""

# Set the project
echo "🔧 Setting GCP project..."
gcloud config set project $PROJECT_ID

# Check if instance already exists
if gcloud compute instances describe $INSTANCE_NAME --zone=$ZONE &> /dev/null; then
    echo "⚠️  Instance $INSTANCE_NAME already exists"
    read -p "Do you want to delete and recreate it? (y/N): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        echo "🗑️  Deleting existing instance..."
        gcloud compute instances delete $INSTANCE_NAME --zone=$ZONE --quiet
    else
        echo "ℹ️  Using existing instance"
        INSTANCE_EXISTS=true
    fi
fi

# Create VM instance if it doesn't exist
if [ "$INSTANCE_EXISTS" != "true" ]; then
    echo "🖥️  Creating VM instance..."
    gcloud compute instances create $INSTANCE_NAME \
        --zone=$ZONE \
        --machine-type=$MACHINE_TYPE \
        --image-family=ubuntu-2204-lts \
        --image-project=ubuntu-os-cloud \
        --boot-disk-size=$BOOT_DISK_SIZE \
        --tags=http-server,discord-bot \
        --metadata=startup-script='#!/bin/bash
apt-get update
apt-get install -y git build-essential
'
    echo "✅ VM instance created successfully"
fi

# Wait for the instance to be ready
echo "⏳ Waiting for instance to be ready..."
sleep 10

# Get the external IP
EXTERNAL_IP=$(gcloud compute instances describe $INSTANCE_NAME --zone=$ZONE --format='get(networkInterfaces[0].accessConfigs[0].natIP)')
echo "🌐 External IP: $EXTERNAL_IP"

# Create firewall rule for health check (port 3000)
if ! gcloud compute firewall-rules describe allow-discord-bot-health &> /dev/null; then
    echo "🔥 Creating firewall rule for health check..."
    gcloud compute firewall-rules create allow-discord-bot-health \
        --allow tcp:3000 \
        --source-ranges 0.0.0.0/0 \
        --target-tags discord-bot \
        --description "Allow access to Discord bot health check endpoint"
    echo "✅ Firewall rule created"
else
    echo "ℹ️  Firewall rule already exists"
fi

echo ""
echo "📦 Preparing deployment package..."

# Build the project locally
echo "🔨 Building TypeScript project..."
npm run build

# Create deployment package (WITHOUT node_modules - will install on VM)
echo "📦 Creating deployment archive..."
tar -czf discord-bot-deploy.tar.gz \
    dist/ \
    package.json \
    package-lock.json \
    ecosystem.config.js \
    .env 2>/dev/null || tar -czf discord-bot-deploy.tar.gz \
    dist/ \
    package.json \
    package-lock.json \
    ecosystem.config.js

echo "📤 Uploading deployment package to VM..."
gcloud compute scp discord-bot-deploy.tar.gz $INSTANCE_NAME:~/ --zone=$ZONE

# Create setup script
cat > setup-vm.sh << 'EOF'
#!/bin/bash
set -e

echo "🔧 Setting up Discord bot on VM..."

# Install Node.js 20
if ! command -v node &> /dev/null; then
    echo "📥 Installing Node.js..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
    node --version
    npm --version
else
    echo "✅ Node.js already installed: $(node --version)"
fi

# Extract deployment package
echo "📦 Extracting deployment package..."
rm -rf ~/discord-bot
mkdir -p ~/discord-bot
cd ~/discord-bot
tar -xzf ~/discord-bot-deploy.tar.gz

# Install production dependencies on VM (critical for native modules like canvas)
echo "📥 Installing production dependencies..."
npm ci --production

# Install PM2 globally
if ! command -v pm2 &> /dev/null; then
    echo "📥 Installing PM2..."
    sudo npm install -g pm2
else
    echo "✅ PM2 already installed"
fi

# Create logs directory
mkdir -p logs

# Stop any existing bot process
pm2 stop discord-bot 2>/dev/null || true
pm2 delete discord-bot 2>/dev/null || true

# Start the bot with PM2
echo "🚀 Starting Discord bot with PM2..."
pm2 start ecosystem.config.js

# Configure PM2 to start on boot
echo "⚙️  Configuring PM2 startup..."
pm2 startup systemd -u $USER --hp $HOME | grep "sudo" | bash
pm2 save

# Show status
pm2 status
pm2 logs discord-bot --lines 20

echo ""
echo "✅ Discord bot deployment complete!"
echo "🌐 Health check URL: http://$(curl -s ifconfig.me):3000/health"
echo ""
echo "📊 Useful PM2 commands:"
echo "   pm2 status          - Show bot status"
echo "   pm2 logs discord-bot - Show bot logs"
echo "   pm2 restart discord-bot - Restart bot"
echo "   pm2 monit           - Real-time monitoring"
EOF

# Upload and run setup script
echo "📤 Uploading setup script..."
gcloud compute scp setup-vm.sh $INSTANCE_NAME:~/ --zone=$ZONE

echo "⚙️  Running setup script on VM..."
gcloud compute ssh $INSTANCE_NAME --zone=$ZONE --command="chmod +x ~/setup-vm.sh && ~/setup-vm.sh"

# Clean up local files
rm -f discord-bot-deploy.tar.gz setup-vm.sh

echo ""
echo "=========================================="
echo "✅ Deployment Complete!"
echo "=========================================="
echo ""
echo "🌐 External IP: $EXTERNAL_IP"
echo "🏥 Health Check: http://$EXTERNAL_IP:3000/health"
echo ""
echo "🔌 SSH to VM:"
echo "   gcloud compute ssh $INSTANCE_NAME --zone=$ZONE"
echo ""
echo "📊 Monitor bot:"
echo "   gcloud compute ssh $INSTANCE_NAME --zone=$ZONE --command='pm2 monit'"
echo ""
echo "📝 View logs:"
echo "   gcloud compute ssh $INSTANCE_NAME --zone=$ZONE --command='pm2 logs discord-bot'"
echo ""
echo "🔄 Restart bot:"
echo "   gcloud compute ssh $INSTANCE_NAME --zone=$ZONE --command='pm2 restart discord-bot'"
echo ""
echo "⚠️  Remember to add your .env file with Discord token and API keys!"
echo "   gcloud compute scp .env $INSTANCE_NAME:~/discord-bot/ --zone=$ZONE"
echo ""
