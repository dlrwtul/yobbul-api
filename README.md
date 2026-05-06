# Yobbul API

Backend de la plateforme Yobbul : 8 services NestJS (1 gateway + 7 microservices) qui communiquent via Kafka, partagent un schéma Prisma (PostgreSQL) et exposent une API REST unifiée sur le port 3000 + WebSocket temps réel sur le port 3003.

---

## Prérequis

| Outil | Version | Vérification |
|---|---|---|
| Node.js | >= 22.x | `node --version` |
| npm | >= 10.x | `npm --version` |
| Docker Desktop | >= 4.x | requis pour Postgres, Redis, Kafka, MongoDB |
| Docker Compose | >= 2.x | inclus avec Docker Desktop |

---

## Installation rapide

```bash
cd yobbul-api

# 1. Dépendances
npm install

# 2. Variables d'environnement
cp .env.example .env
# Éditer .env : DATABASE_URL, Redis, Kafka, JWT keys, AT_API_KEY, WAVE_API_KEY…

# 3. Clés JWT RS256 (une seule fois par environnement)
npx ts-node scripts/generate-keys.ts
# → copier JWT_PRIVATE_KEY_BASE64 et JWT_PUBLIC_KEY_BASE64 dans .env

# 4. Infrastructure locale
docker compose up -d

# 5. Base de données
npx prisma migrate dev
npx prisma db seed   # données de test (optionnel)

# 6. Démarrer les services (chacun en watch)
npm run start:gateway       # → :3000 (point d'entrée unique REST)
npm run start:auth          # → :3001 (interne Docker uniquement)
npm run start:orders        # → :3002
npm run start:tracking      # → :3003 (WebSocket — exposé directement)
npm run start:payments      # → :3004
npm run start:notifications # → :3005
npm run start:drivers       # → :3006
npm run start:chat          # → :3008
```

> En développement local, démarrer le gateway en premier. Les clients mobiles et l'admin ne communiquent qu'avec `:3000` (REST) et `:3003` (WebSocket).

---

## Variables d'environnement

### Base de données

| Variable | Description | Exemple | Requis |
|---|---|---|---|
| `DATABASE_URL` | Connexion PostgreSQL | `postgresql://yobbul:pass@localhost:5432/yobbul_db` | Oui |
| `MONGODB_URI` | Connexion MongoDB (chat) | `mongodb://yobbul:pass@localhost:27017/yobbul_chat` | Oui |

### Cache et messagerie

| Variable | Description | Exemple | Requis |
|---|---|---|---|
| `REDIS_HOST` | Hôte Redis | `localhost` | Oui |
| `REDIS_PORT` | Port Redis | `6379` | Oui |
| `REDIS_PASSWORD` | Mot de passe Redis | `redispassword` | Oui |
| `KAFKA_BROKERS` | Liste des brokers | `localhost:9092` | Oui |
| `KAFKA_CLIENT_ID` | Identifiant client Kafka | `yobbul-api` | Oui |
| `KAFKA_GROUP_ID` | Groupe de consommateurs | `yobbul-consumers` | Oui |

### JWT RS256

| Variable | Description | Exemple | Requis |
|---|---|---|---|
| `JWT_PRIVATE_KEY_BASE64` | Clé privée RSA-2048 (base64) | *(generate-keys.ts)* | Oui |
| `JWT_PUBLIC_KEY_BASE64` | Clé publique RSA-2048 (base64) | *(idem)* | Oui |
| `JWT_EXPIRES_IN` | Durée access token | `1h` | Oui |
| `JWT_REFRESH_EXPIRES_IN` | Durée refresh token | `30d` | Oui |

### Intégrations externes

| Variable | Description | Exemple | Requis |
|---|---|---|---|
| `AT_API_KEY` | AfricasTalking — envoi SMS OTP | `sandbox` | Oui |
| `AT_USERNAME` | Username AfricasTalking | `sandbox` | Oui |
| `WAVE_API_KEY` | Paiement Wave Sénégal | `wv_prod_...` | Oui |
| `WAVE_WEBHOOK_SECRET` | Validation signature webhook | `whs_...` | Oui |
| `CINETPAY_API_KEY` | Paiement CinetPay | `...` | Oui |
| `FIREBASE_PROJECT_ID` | Firebase push notifications | `yobbul-prod` | Oui |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Service account Firebase (base64) | `...` | Oui |
| `AI_SERVICE_URL` | URL du service IA Python | `http://localhost:3007` | Oui |
| `ANTHROPIC_API_KEY` | Clé Anthropic (transmise au service IA) | `sk-ant-...` | Non |
| `AWS_BUCKET_NAME` | Bucket S3 (photos, KYC) | `yobbul-uploads-dev` | Oui |
| `AWS_REGION` | Région AWS | `af-south-1` | Oui |
| `AWS_ACCESS_KEY_ID` | Clé accès AWS | `AKIA...` | Oui |
| `AWS_SECRET_ACCESS_KEY` | Secret AWS | `...` | Oui |
| `AWS_CLOUDFRONT_URL` | CDN pour les assets | `https://cdn.yobbul.sn` | Non |
| `GOOGLE_DOCUMENT_AI_PROJECT_ID` | GCP project (OCR KYC) | `yobbul-prod` | Non |
| `GOOGLE_DOCUMENT_AI_PROCESSOR_ID` | Processor Document AI | `...` | Non |
| `GOOGLE_APPLICATION_CREDENTIALS` | Chemin service account GCP | `/path/to/sa.json` | Non |

### Application

| Variable | Description | Exemple | Requis |
|---|---|---|---|
| `NODE_ENV` | Environnement d'exécution | `development` | Oui |
| `CORS_ORIGINS` | Origines CORS autorisées | `http://localhost:5173` | Oui |
| `THROTTLE_TTL` | Fenêtre rate-limit (ms) | `60000` | Non |
| `THROTTLE_LIMIT` | Nb max requêtes par fenêtre | `100` | Non |

---

## Architecture

```
yobbul-api/
├── apps/
│   ├── gateway/         # Point d'entrée unique REST — proxy HTTP natif Node.js
│   │                    #   :3000 (exposé)  GET /health
│   │                    #   Routing : /api/v1/auth/* → auth:3001
│   │                    #            /api/v1/orders/* → orders:3002
│   │                    #            /api/v1/payments/* → payments:3004
│   │                    #            /api/v1/notifications/* → notifications:3005
│   │                    #            /api/v1/drivers/* → drivers:3006
│   │                    #            /api/v1/chat/* → chat:3008
│   │                    #            /api/v1/admin/* → auth:3001
│   │
│   ├── auth/            # OTP SMS (AfricasTalking), JWT RS256, refresh tokens
│   │                    #   :3001 (interne)  POST /request-otp  /verify-otp  /refresh  /logout
│   │                    #                    GET  /me
│   │
│   ├── orders/          # Cycle de vie complet des commandes, estimation IA, photos S3
│   │                    #   :3002 (interne)  POST /estimate  /  /:id/confirm-pickup|delivery
│   │                    #                    GET  /  /:id   PATCH /:id/cancel  /:id/rate
│   │
│   ├── tracking/        # WebSocket Socket.io — positions livreurs + statuts temps réel
│   │                    #   :3003 (exposé, WebSocket non proxyfié)
│   │                    #   WS  /tracking  |  GET /:id/share-token
│   │
│   ├── payments/        # Webhooks Wave & CinetPay, calcul des gains livreurs
│   │                    #   :3004 (interne, consommateur Kafka order.delivered)
│   │
│   ├── notifications/   # Fan-out push Firebase / SMS / email — consommateur Kafka
│   │                    #   :3005 (interne)  POST /push/bulk  (admin)
│   │
│   ├── drivers/         # Inscription, KYC, missions, statut en ligne, position GPS
│   │                    #   :3006 (interne)  POST /register  /missions/:id/accept|reject
│   │                    #                    GET  /me   PUT /me/online|offline|location
│   │
│   └── chat/            # Chat temps réel client-livreur — backend MongoDB (stub)
│                        #   :3008 (interne)
│
├── libs/
│   ├── common/          # JwtVerifyGuard, RolesGuard, @CurrentUser, @Roles,
│   │                    #   filtres d'exception globaux, JwtVerifyModule
│   ├── prisma/          # PrismaService singleton partagé par tous les apps/
│   └── events/          # Topics Kafka (constantes) + interfaces des payloads
│
├── prisma/
│   ├── schema.prisma    # Modèles : User, Driver, Order, Payment, KycDocument,
│   │                    #   DriverEarning, PromoCode, NotificationLog, AdminAuditLog
│   └── migrations/      # Historique versionné des migrations Prisma
│
├── scripts/
│   └── generate-keys.ts # Génère paire RSA-2048 et encode en base64 pour .env
│
├── load-tests/          # Scénarios k6 : estimate HTTP (100 VUs) + tracking WS (50)
└── docker-compose.yml   # Postgres 16 · Redis 7 · Kafka 7.6 · Zookeeper · MongoDB · MailHog
```

### Flux d'une commande (event-driven Kafka)

```
[Client]
  │  POST /api/v1/orders/estimate
  ├──────────────────────────────► orders-service ──► ai-service (tarif + ETA)
  │◄─── { final_price, eta } ─────────────────────────────────────────────────
  │
  │  POST /api/v1/orders
  ├──────────────────────────────► orders-service
  │                                       │ emit → order.created (Kafka)
  │                                       │    ├── notifications-service (push client)
  │                                       │    └── tracking-service (room WS créée)
  │
  │  [Livreur accepte via /missions/:id/accept]
  │                                       │ emit → order.assigned (Kafka)
  │                                       │    ├── notifications-service (push client + livreur)
  │                                       │    └── tracking-service (broadcast GPS en continu)
  │
  │  [Livreur appelle POST /:id/confirm-delivery]
  │                                       │ emit → order.delivered (Kafka)
  │                                            ├── payments-service (calcul gains livreur)
  │                                            └── notifications-service (push + invite notation)
```

---

## Commandes disponibles

```bash
# Développement — hot-reload (ts-node-dev)
npm run start:gateway       # gateway               :3000 ← démarrer en premier
npm run start:auth          # auth-service          :3001 (interne)
npm run start:orders        # orders-service        :3002 (interne)
npm run start:tracking      # tracking-service (WS) :3003
npm run start:payments      # payments-service      :3004 (interne)
npm run start:notifications # notifications-service :3005 (interne)
npm run start:drivers       # drivers-service       :3006 (interne)
npm run start:chat          # chat-service          :3008 (interne)

# Build production
npm run build               # Tous les services
npm run build:auth          # Un service spécifique

# Qualité
npm run lint                # ESLint --fix (apps/ + libs/)
npm run format              # Prettier en écriture
npm run type-check          # tsc --noEmit sans build

# Tests
npm test                    # Tous les tests unitaires (Jest)
npm run test:watch          # Mode watch
npm run test:cov            # Couverture → coverage/lcov-report/index.html

# Base de données
npx prisma migrate dev --name <nom>   # Créer + appliquer une migration
npx prisma generate                   # Régénérer le client après modif schema
npx prisma studio                     # Interface graphique → localhost:5555
npx prisma db seed                    # Insérer les données de test

# Infrastructure Docker
docker compose up -d        # Démarrer tous les services infra
docker compose down         # Arrêter
docker compose down -v      # Arrêter + supprimer les volumes
docker compose logs -f      # Suivre les logs en temps réel
```

---

## API / Endpoints

> Tous les appels REST passent par le **gateway :3000**. Les ports internes (3001–3008) ne sont accessibles que depuis le réseau Docker.

### Gateway — :3000

| Méthode | Path | Description |
|---|---|---|
| `GET` | `/health` | Santé du gateway + liste des routes actives |

### Auth — via gateway `/api/v1/auth`

| Méthode | Path | Description |
|---|---|---|
| `POST` | `/request-otp` | Envoie un OTP SMS au numéro fourni |
| `POST` | `/verify-otp` | Vérifie l'OTP → access token + refresh token |
| `POST` | `/refresh` | Renouvelle l'access token via le refresh token |
| `POST` | `/logout` | Révoque le refresh token |
| `GET` | `/me` | Profil de l'utilisateur authentifié |

### Orders — via gateway `/api/v1/orders`

| Méthode | Path | Description |
|---|---|---|
| `POST` | `/estimate` | Estimation tarif (IA) et ETA avant création |
| `POST` | `/` | Créer une commande |
| `GET` | `/` | Lister ses commandes (paginé, filtré) |
| `GET` | `/:id` | Détail d'une commande |
| `PATCH` | `/:id/cancel` | Annuler une commande |
| `PATCH` | `/:id/rate` | Évaluer la livraison (1-5 étoiles) |
| `POST` | `/:id/confirm-pickup` | Livreur confirme la collecte |
| `POST` | `/:id/confirm-delivery` | Livreur confirme la livraison |

### Tracking — :3003 (connexion directe, WebSocket non proxyfié)

| Type | Chemin / Événement | Description |
|---|---|---|
| WS | `ws://…/tracking` | Connexion au namespace temps réel |
| emit `subscribe` | `{ orderId }` | S'abonner aux mises à jour d'une commande |
| on `driver:location` | `{ lat, lng, heading }` | Position GPS du livreur |
| on `order:status` | `{ status, updatedAt }` | Changement de statut |
| `GET` | `/api/v1/tracking/:id/share-token` | Token suivi public (sans auth) |

### Drivers — via gateway `/api/v1/drivers`

| Méthode | Path | Description |
|---|---|---|
| `POST` | `/register` | Créer un compte livreur |
| `GET` | `/me` | Profil du livreur connecté |
| `PUT` | `/me/online` | Passer disponible |
| `PUT` | `/me/offline` | Passer indisponible |
| `PUT` | `/me/location` | Mettre à jour la position GPS |
| `POST` | `/missions/:order_id/accept` | Accepter une mission |
| `POST` | `/missions/:order_id/reject` | Refuser une mission |

### Notifications — via gateway `/api/v1/notifications`

| Méthode | Path | Description | Rôle |
|---|---|---|---|
| `POST` | `/push/bulk` | Push Firebase vers une liste d'utilisateurs | admin |

---

## Tests

```bash
# Tous les tests unitaires
npm test

# Un fichier spécifique
npx jest apps/auth/src/auth.service.spec.ts

# Mode watch (re-run à chaque modification)
npm run test:watch

# Couverture (HTML généré dans coverage/)
npm run test:cov
open coverage/lcov-report/index.html
```

**Seuils de couverture** (package.json → jest.coverageThreshold) :
- Lignes / Fonctions / Instructions : **80 %**
- Branches : **60 %**

---

## Déploiement

### Docker

```bash
# Build d'un service individuel
docker build --build-arg SERVICE=auth -t yobbul/auth:latest .

# Run en production
docker run -d \
  --env-file .env.production \
  -p 3001:3001 \
  --name yobbul-auth \
  yobbul/auth:latest

# Stack complète en production
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# Statut
docker compose ps
docker compose logs auth --tail=100
```

### Kubernetes

```bash
# Appliquer tous les manifests
kubectl apply -f k8s/

# Suivre le déploiement
kubectl rollout status deployment/yobbul-auth -n yobbul

# Inspecter les pods
kubectl get pods -n yobbul
kubectl logs -n yobbul deployment/yobbul-orders --tail=200

# Mise à l'échelle
kubectl scale deployment/yobbul-orders --replicas=3 -n yobbul
```

### Tests de charge (k6)

```bash
# Installer k6 : https://k6.io/docs/get-started/installation/
export LOAD_TEST_TOKEN=$(npx ts-node scripts/generate-load-test-token.ts)

# Scénario combiné : 100 VUs HTTP + 50 connexions WebSocket
./load-tests/run.sh combined

# Rapports HTML → load-tests/results/combined-report.html
```
