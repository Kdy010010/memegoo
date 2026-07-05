# 밈고 보안 설계 노트

## 1. SQL 인젝션 방지

이 프로젝트에서 SQL 인젝션은 여러 겹으로 차단됩니다.

첫째, 모든 데이터 접근은 Prisma 쿼리 빌더(`findMany`, `create`, `deleteMany` 등)로만 이루어집니다. Prisma는 사용자 값을 SQL 문자열에 이어붙이지 않고 항상 바인딩 파라미터(`$1`, `$2`)로 전달하므로, 검색어에 `'; DROP TABLE "Post"; --`를 넣어도 그 문자열 자체를 검색할 뿐입니다. 실제 예시는 `src/app/api/posts/route.ts`의 검색 처리(`text: { contains: q }`)를 보세요.

둘째, raw SQL이 꼭 필요해지는 경우를 대비한 규칙입니다. 태그드 템플릿 형태의 `$queryRaw`는 `${}` 안의 값을 자동으로 파라미터 바인딩하므로 안전합니다.

```ts
// 안전 — ${} 값은 바인딩 파라미터로 전달됨
await prisma.$queryRaw`SELECT id FROM "Post" WHERE text ILIKE ${"%" + q + "%"}`;

// 위험 — 문자열 결합. 이 프로젝트에서는 사용 금지
await prisma.$queryRawUnsafe(`SELECT id FROM "Post" WHERE text ILIKE '%${q}%'`);
```

셋째, DB에 닿기 전 입력 검증입니다. 모든 API 바디와 URL 파라미터는 `src/lib/validation.ts`의 zod 스키마로 형태·길이·문자 집합을 검증합니다. 닉네임은 한글/영문/숫자만 허용하고, 게시글 ID는 cuid 형식만 통과시키므로 이상 입력은 쿼리에 도달하기 전에 400으로 걸러집니다.

## 2. 임베드 코드 삽입과 XSS 방어

현재 정책은 **모든 https URL 임베드 허용**입니다. 그래도 저장형 XSS는 다음 구조로 막습니다 (`src/lib/embed.ts`).

1. 붙여넣은 `<iframe>` 코드에서 `src` 속성값만 추출하고 나머지 HTML(onload, srcdoc, script 등)은 전부 버립니다. 사용자 HTML이 그대로 저장/렌더링되는 일은 없습니다.
2. `new URL()`로 파싱해 `https:`만 통과시킵니다. `javascript:`, `data:` 같은 실행 스킴은 여기서 차단됩니다.
3. YouTube/Vimeo/Scratch는 정규화된 embed URL로 재조립하고, 그 외 URL은 파싱된 형태 그대로 통과합니다.
4. DB에는 `(embedProvider, embedSrc)` 두 문자열만 저장합니다.
5. 렌더링은 프론트가 직접 만든 `<iframe sandbox="…">`로만 하고, CSP는 `frame-src https:`로 완화하되 `object-src 'none'`은 유지합니다.

전체 URL 허용의 잔여 리스크: 악성/피싱 페이지도 프레임 안에 노출될 수 있고(단, sandbox 덕에 부모 페이지 접근·최상위 탐색은 불가), 반대로 많은 일반 사이트는 자체 `X-Frame-Options`로 표시를 거부해 빈 화면이 됩니다. 공개 서비스로 키운다면 신고/차단 기능과 도메인 차단목록(denylist)을 붙이는 것을 권장하며, `parseEmbed`의 마지막 폴백 반환을 지우면 언제든 허용목록 방식으로 되돌릴 수 있습니다.

검증은 클라이언트에서도 하지만, 서버(`POST /api/posts`)에서 **다시** 수행합니다. 클라이언트 검증은 UX용이고 보안 경계는 항상 서버입니다.

## 3. 그 외 적용된 것들

인증 토큰은 `httpOnly` + `SameSite=Lax` 쿠키로 저장해 스크립트 탈취와 기본적인 CSRF를 완화하고, 비밀번호는 bcrypt(cost 12)로만 저장합니다. 로그인 실패 시 계정 존재 여부를 구분해 알려주지 않습니다. 글 삭제는 `WHERE id AND authorId` 조합으로 소유권을 쿼리 안에서 검사해 IDOR을 막고, 작성자 ID는 클라이언트 입력이 아니라 세션에서만 가져옵니다. 만료된 게시글은 피드 쿼리에서 `expiresAt > now()`로 즉시 숨겨지고, 시간당 크론(`/api/cron/cleanup`, Bearer 토큰 필요)이 실제로 삭제합니다.

## 4. 프로덕션 전 추가 권장 사항

로그인/가입/글쓰기 엔드포인트에 레이트 리밋(예: Upstash Ratelimit)을 붙이고, 이미지는 data URL 대신 S3/R2에 업로드해 URL만 저장하세요. 배포 시 HTTPS를 강제(HSTS)하고 `SESSION_SECRET`은 반드시 무작위 값으로 교체해야 합니다.
