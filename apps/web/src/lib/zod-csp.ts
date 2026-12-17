import { z } from 'zod';

// 운영 CSP는 eval을 막는다. Zod가 스키마를 만들 때 eval을 시험해 보지 않도록 main.tsx가 가장 먼저 불러온다.
z.config({ jitless: true });
