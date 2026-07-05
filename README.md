# 밈고! (MemeGo) — 소멸형 밈 커뮤니티 서버

Next.js 14 (App Router) + Prisma + PostgreSQL 풀스택 버전입니다.
게시글은 유통기한(1/3/7일)이 지나면 피드에서 사라지고, 크론이 실제로 삭제합니다.

## 기능
- 계정: 가입/로그인/로그아웃 (bcrypt 해시, httpOnly 세션 쿠키)
- 게시글: 텍스트 + 사진(클라이언트 압축) + 유통기한 선택
- 임베드: 아무 https 링크나 iframe 코드 붙여넣기 → 서버에서 src 추출·https 검증 후 sandbox iframe 렌더링 (YouTube/Vimeo/Scratch는 자동 정규화)
- 좋아요 토글, 댓글, 대댓글(1단계)
- 자동 소멸: 피드 쿼리 필터 + 시간당 청소 크론
- 보안: SQL 인젝션/XSS/IDOR 방어 — 자세한 내용은 SECURITY.md

## 실행 방법
```bash
npm install
cp .env.example .env        # DATABASE_URL, SESSION_SECRET, CRON_SECRET 채우기
npx prisma db push          # 스키마를 DB에 반영 (또는 npm run db:migrate)
npm run dev                 # http://localhost:3000
```

PostgreSQL이 없다면 Neon(https://neon.tech) 무료 DB를 만들어 DATABASE_URL에 넣는 게 가장 빠릅니다.

## API 요약
| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | /api/auth/register | 가입 (name, avatar, password) |
| POST | /api/auth/login | 로그인 |
| POST | /api/auth/logout | 로그아웃 |
| GET | /api/auth/me | 세션 확인 |
| GET | /api/posts?q= | 피드 (검색 지원, 만료 글 제외) |
| POST | /api/posts | 작성 (text, imageData, embedInput, expiryDays: 1\|3\|7) |
| DELETE | /api/posts/:id | 본인 글 삭제 |
| POST | /api/posts/:id/like | 좋아요 토글 |
| POST | /api/posts/:id/comments | 댓글/대댓글 (parentId 있으면 답글) |
| GET | /api/cron/cleanup | 만료 글 삭제 (Bearer CRON_SECRET) |

## 구조
```
prisma/schema.prisma        # User / Post / Comment(자기참조) / Like
src/lib/prisma.ts           # Prisma 싱글턴
src/lib/session.ts          # jose JWT 쿠키 세션
src/lib/validation.ts       # zod 입력 검증
src/lib/embed.ts            # 임베드 허용목록 파서
src/app/api/**              # 라우트 핸들러
src/app/page.tsx            # 데모 프론트엔드
```
