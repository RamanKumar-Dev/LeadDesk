# Scaling LeadDesk

LeadDesk can scale reliably through a pragmatic five-step progression as lead volume grows:

1. **Optimize MongoDB queries and indexes:** Keep targeted indexes on `createdAt`, `status`, `budget`, `email`, and `phone` (plus compound `{ status: 1, createdAt: -1 }`). Rely on server-side pagination, projections, and `$facet` aggregations rather than loading full collections into memory.
2. **Scale stateless instances horizontally:** Run multiple Next.js instances behind a load balancer or serverless platform (such as Vercel). Existing JWT cookie sessions and MongoDB-backed rate limiting work across instances without in-memory state.
3. **Separate background webhook processing:** Move `POST /api/cron/webhooks` to a dedicated scheduled worker so outbound HTTP retries and timeouts do not compete with user-facing API traffic.
4. **Introduce a durable queue when justified:** At high throughput, offload webhook deliveries and large CSV exports (using streaming cursors) to a dedicated message queue such as SQS, RabbitMQ, or Redis-backed workers.
5. **Add monitoring and recovery:** Track latency, error rates, rate-limit spikes, and failed webhook counts with alerting. Maintain automated MongoDB Atlas backups and test restore procedures regularly. Cache read-heavy dashboard statistics briefly only if query load warrants it.
