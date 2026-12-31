#!/usr/bin/env bash
set -euo pipefail

# Bootstrap Ubuntu 22.04/24.04 EC2 instance for Aura AI (API + Worker + Next.js + Nginx + PM2)

sudo apt-get update -y
sudo apt-get install -y curl git build-essential mysql-client nginx certbot python3-certbot-nginx ca-certificates

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

sudo npm install -g pnpm@9.15.4 pm2

# Install AWS RDS global TLS certificate bundle
sudo mkdir -p /etc/ssl/certs
sudo curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  -o /etc/ssl/certs/rds-global-bundle.pem
sudo chmod 644 /etc/ssl/certs/rds-global-bundle.pem

# Enable PM2 startup hook
pm2 startup systemd -u "$USER" --hp "$HOME" || true

echo "Bootstrap complete. Next:"
echo "  1. Clone repo and copy .env.production.example to .env.v2 with RDS & secret values"
echo "  2. Copy infra/nginx/aura.conf.template to /etc/nginx/sites-available/aura and enable it"
echo "  3. Run ./infra/scripts/deploy.sh"
