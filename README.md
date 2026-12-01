# Hexa Décodeur — Site vitrine

Site vitrine one-page de **Anthony Exartier** (*Hexa Décodeur*), développeur full-stack augmenté par l'IA.

Interface cyberpunk / HUD, déployée sur Vercel avec formulaire de contact (Resend) et protections anti-spam.

## Aperçu

- **Accueil** — présentation et assistant d'intro
- **À propos** — parcours et approche
- **Services** — types de produits et fonctionnalités
- **Expertises** — grille « Mon Arsenal »
- **Projets** — carousel de réalisations
- **Contact** — coordonnées + formulaire « Initialiser une mission »

## Stack

| Couche | Technologies |
|--------|--------------|
| Front | React 19, Vite 7, JavaScript |
| UI | CSS custom, [react-icons](https://react-icons.github.io/react-icons/) |
| API | Vercel Function (`api/contact.js`) + [Resend](https://resend.com) |
| Anti-spam | Cloudflare Turnstile, Upstash Redis (`@upstash/ratelimit`), Zod |
| Tooling | ESLint, Vitest, pnpm |

## Prérequis

- [Node.js](https://nodejs.org/) 18+
- [pnpm](https://pnpm.io/)
- Compte [Resend](https://resend.com)
- Widget [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) (mode Managed)
- Base [Upstash Redis](https://upstash.com/) (offre gratuite suffisante)
- [Vercel CLI](https://vercel.com/docs/cli) pour tester l’API en local (`vercel dev`)

## Installation

```bash
git clone https://github.com/hexadecodeur/hexadecodeur.git
cd hexadecodeur
pnpm install
cp .env.example .env.local
```

Renseigne les variables dans `.env.local` (voir ci-dessous).

## Scripts

| Commande | Description |
|----------|-------------|
| `pnpm dev` | Front Vite seul (l’API `/api/contact` n’est **pas** disponible) |
| `vercel dev` | Front + fonctions Vercel (test du formulaire complet) |
| `pnpm build` | Build de production dans `dist/` |
| `pnpm preview` | Prévisualisation du build front |
| `pnpm lint` | Vérification ESLint |
| `pnpm test` | Vitest en mode watch |
| `pnpm test:run` | Vitest une seule passe (CI) |

## Formulaire de contact

Le front envoie un `POST /api/contact` (JSON + jeton Turnstile) vers la fonction Vercel.

Pipeline serveur (fail-closed) :

1. Extraction IP fiable (en-têtes Vercel)
2. Rate limit des **tentatives** / IP
3. Lecture du corps avec plafond d’octets réel
4. Honeypot `website`
5. Validation Zod
6. Vérification Cloudflare Turnstile
7. Filtre domaines / obfuscation
8. Réservation dédup Redis (`pending` → `sent`)
9. Quotas d’**autorisation d’envoi** (IP / email)
10. Envoi Resend + `Idempotency-Key`
11. Logs structurés (sans secrets, tokens, IP brutes ni message complet)

### Variables d’environnement

À configurer dans **Vercel → Settings → Environment Variables**, et en local dans `.env.local` (voir `.env.example`) :

| Variable | Rôle |
|----------|------|
| `RESEND_API_KEY` | Clé API Resend (**jamais** préfixer par `VITE_`) |
| `CONTACT_FROM` | Expéditeur (domaine vérifié chez Resend) |
| `CONTACT_TO` | Destinataire |
| `VITE_TURNSTILE_SITE_KEY` | Site key Turnstile (front) |
| `TURNSTILE_SECRET_KEY` | Secret Turnstile (serveur) |
| `CONTACT_ALLOWED_HOSTNAMES` | Hostnames acceptés par Siteverify (virgules) |
| `UPSTASH_REDIS_REST_URL` | URL REST Upstash |
| `UPSTASH_REDIS_REST_TOKEN` | Token REST Upstash |
| `CONTACT_HASH_SECRET` | Secret HMAC (≥ 16 caractères) pour clés Redis pseudonymisées |

#### Seuils optionnels

| Variable | Défaut | Signification |
|----------|--------|---------------|
| `CONTACT_RL_ATTEMPTS_PER_MIN` | `5` | Tentatives / IP / minute |
| `CONTACT_RL_SUCCESS_PER_HOUR` | `3` | Autorisations d’envoi / IP / heure |
| `CONTACT_RL_EMAIL_PER_DAY` | `5` | Autorisations d’envoi / email / jour |
| `CONTACT_DEDUP_PENDING_TTL_SECONDS` | `120` | TTL réservation pending |
| `CONTACT_DEDUP_SENT_TTL_SECONDS` | `86400` | TTL empreinte sent (24 h) |
| `CONTACT_MAX_PAYLOAD_BYTES` | `12288` | Taille max du corps HTTP |
| `CONTACT_BLOCKED_DOMAINS` | _(vide)_ | Domaines bloqués additionnels |

Les quotas « succès » comptent les **autorisations d’envoi**, pas la délivrance SMTP.

### Configuration Cloudflare Turnstile

1. Crée un widget **Managed** dans le dashboard Cloudflare.
2. Ajoute les hostnames du site (`hexadecodeur.fr`, `localhost` pour les tests).
3. Copie la site key dans `VITE_TURNSTILE_SITE_KEY` et le secret dans `TURNSTILE_SECRET_KEY`.
4. L’action attendue côté serveur est `contact`.

### Configuration Upstash

1. Crée une base Redis (région proche de ta Function Vercel).
2. Copie `UPSTASH_REDIS_REST_URL` et `UPSTASH_REDIS_REST_TOKEN`.
3. Dans le dashboard Vercel, colle l’URL **sans guillemets** (ex. `https://….upstash.io`). Des guillemets autour de la valeur provoquent un `UrlError` et un 500.
4. En cas d’indisponibilité Redis, le formulaire répond `503` et **n’envoie pas** d’email.

### Configuration Vercel

1. Déclare toutes les variables serveur + `VITE_TURNSTILE_SITE_KEY` pour Production / Preview.
2. Redéploie après modification des variables `VITE_*` (rebuild front requis).
3. Teste avec `vercel dev` en local pour exercer `/api/contact`.

### Sécurité

- Turnstile Managed (front + Siteverify serveur, timeout, hostname/action)
- Rate limiting distribué Upstash (fail-closed, pas de store mémoire)
- Validation Zod stricte (enums + `typeAnswers`)
- Honeypot + domaines bloqués + dédup atomique pending/sent
- URLs utilisateur neutralisées dans les notifications texte
- Clés / secrets uniquement côté serveur

## Structure du projet

```
api/
└── contact.js           # Entry Vercel Function
lib/contact/             # Pipeline anti-spam (hors routes publiques)
src/
├── components/          # UI (ContactForm, TurnstileWidget, …)
├── data/                # Données (questions formulaire, projets…)
├── pages/
└── …
```

## Personnalisation

- **Technologies** → `src/data/arsenal.js`
- **Projets** → `src/data/projects.js`
- **Questions formulaire** → `src/data/contactForm.js`
- **Couleurs & thème** → `src/index.css`
- **Domaines bloqués** → `lib/contact/constants.js` + `CONTACT_BLOCKED_DOMAINS`

## Déploiement

Connecte le dépôt GitHub à Vercel. Le build Vite produit `dist/`, et `api/contact.js` est déployé comme serverless function.

```bash
pnpm build
pnpm test:run
pnpm lint
```

## Auteur

**Anthony Exartier** — Hexa Décodeur

- [LinkedIn](https://linkedin.com/in/anthony-exartier)
- [GitHub](https://github.com/hexadecodeur)
- [hexadecodeur@gmail.com](mailto:hexadecodeur@gmail.com)

## Licence

Voir le fichier [LICENSE](LICENSE).
