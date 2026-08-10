# LMS — Learning Management System

A production-oriented Learning Management System built with modern technologies.

## Tech Stack

**Backend:** Node.js · Express.js · TypeScript · MongoDB · Mongoose  
**Frontend:** React · Vite · TypeScript · TailwindCSS · TanStack Query  
**Auth:** JWT · HTTP-only Cookies · Argon2id · Refresh Token Rotation  
**AI:** Provider-agnostic (OpenAI / Gemini / Mock)  
**DevOps:** Docker · GitHub Actions · Husky · Conventional Commits

## Architecture

```
lms/
├── backend/    # Node.js + Express (Modular Monolith)
├── frontend/   # React + Vite + TypeScript
└── docs/       # Architecture docs & ADRs
```

Backend follows **Controller → Service → Repository → Model** pattern.

## Quick Start

### Prerequisites
- Node.js >= 20
- MongoDB (local or Atlas)
- Git

### Setup

```bash
# Clone
git clone <repo-url>
cd lms

# Backend
cd backend
cp .env.example .env   # Fill in your values
npm install
npm run dev            # http://localhost:3000

# Frontend (new terminal)
cd frontend
npm install
npm run dev            # http://localhost:5173
```

### Health Check

```bash
curl http://localhost:3000/health
```

## Development

### Git Commit Convention

This project uses [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(auth): implement JWT refresh token
fix(course): resolve enrollment validation
docs(api): update OpenAPI spec
```

### Environment Variables

See `backend/.env.example` for all required environment variables.

## Status

🚧 **In Development** — Building phase by phase

| Phase | Status |
|---|---|
| 0. Project Discovery | ✅ Done |
| 1. Architecture | ✅ Done |
| 2. Project Setup | ✅ Done |
| 3. Database Design | 🔄 Next |
| 4. Authentication | ⏳ Pending |
| ... | ... |

## License

MIT
