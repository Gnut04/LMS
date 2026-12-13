import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 10 },  // Baseline
    { duration: '1m', target: 50 },   // Normal Load
    { duration: '30s', target: 100 }, // Stress Test
    { duration: '30s', target: 0 },   // Ramp-down
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';

export default function () {
  const healthRes = http.get(`${BASE_URL}/health/ready`);
  check(healthRes, { 'health/ready is 200': (r) => r.status === 200 });

  const coursesRes = http.get(`${BASE_URL}/api/v1/courses?limit=12`);
  check(coursesRes, { 'courses list is 200': (r) => r.status === 200 });

  sleep(0.5);
}
