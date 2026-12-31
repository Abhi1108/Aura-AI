# Aura AI — AWS EC2 & RDS Deployment Guide (`ap-southeast-2`)

## 1. AWS Prerequisites
- **EC2 (Ubuntu 22.04/24.04, recommended `t3.medium` or larger):**
  - Inbound Security Group: `80` (HTTP), `443` (HTTPS), `22` (SSH restricted to your IP).
- **AWS RDS (MySQL 8.x):**
  - Inbound Security Group: `3306` allowed **only from the EC2 Security Group**.
  - Create database `aura_prod` (UTF-8mb4) and app user credentials.

## 2. Bootstrap EC2
```bash
bash infra/scripts/ec2-bootstrap.sh
```

## 3. Configure Production Environment
```bash
cp .env.production.example .env.v2
# Generate 32-byte secrets:
openssl rand -hex 32
```
Fill in `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, `CORS_ORIGIN`, `GEMINI_API_KEY`, and `SARVAM_API_KEY`.
(If testing on plain HTTP before DNS/SSL is enabled, temporarily set `COOKIE_SECURE=false`.)

## 4. Deploy & Seed First Run
```bash
chmod +x infra/scripts/deploy.sh
./infra/scripts/deploy.sh

# First-time database seed (creates org, default branch, quotas, and admin account):
SEED_ADMIN_EMAIL=admin@yourdomain.com pnpm --filter @aura/db db:seed
```

## 5. Configure Nginx & HTTPS
```bash
sudo cp infra/nginx/aura.conf.template /etc/nginx/sites-available/aura
# Update server_name with your domain
sudo nano /etc/nginx/sites-available/aura
sudo ln -sf /etc/nginx/sites-available/aura /etc/nginx/sites-enabled/aura
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# Issue SSL certificate
sudo certbot --nginx -d app.yourdomain.com
```
