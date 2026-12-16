import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalyticsReport } from "../../services/adminService";
import { Card, CardBody, CardHeader } from "../ui";

export function ReportsChartsGrid({ report }: { report: AnalyticsReport }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {/* 1. Conversation volume over time */}
      <Card>
        <CardHeader
          title="Conversation Volume Over Time"
          description={`Daily started conversations (${report.total_conversations} total)`}
        />
        <CardBody className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
            <LineChart data={report.daily_volume}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fill: "#475569", fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#475569", fontSize: 12 }} />
              <RechartsTooltip />
              <Line
                type="monotone"
                dataKey="total"
                name="Conversations"
                stroke="#0F766E"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: "#0F766E" }}
              />
            </LineChart>
          </ResponsiveContainer>
        </CardBody>
      </Card>

      {/* 2. Conversation Outcomes */}
      <Card>
        <CardHeader
          title="Conversation Outcomes"
          description="Daily self-service, human handoff, and unresolved counts"
        />
        <CardBody className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
            <BarChart data={report.daily_volume}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fill: "#475569", fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#475569", fontSize: 12 }} />
              <RechartsTooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="ai_resolved" name="Self-service" fill="#0F766E" radius={[4, 4, 0, 0]} />
              <Bar dataKey="human_assisted" name="Human handoff" fill="#10233B" radius={[4, 4, 0, 0]} />
              <Bar dataKey="unresolved" name="Unresolved" fill="#92400E" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardBody>
      </Card>

      {/* 3. Customer intent distribution */}
      <Card>
        <CardHeader
          title="Customer Intent Distribution"
          description="Classified query intent across selected cohort"
        />
        <CardBody className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
            <BarChart data={report.intent_distribution}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fill: "#475569", fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#475569", fontSize: 12 }} />
              <RechartsTooltip />
              <Bar dataKey="count" name="Conversations" fill="#10233B" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardBody>
      </Card>

      {/* 4. Most common customer issues */}
      <Card>
        <CardHeader
          title="Most Common Customer Issues"
          description="Volume by support topic"
        />
        <CardBody className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
            <BarChart data={report.issue_distribution} layout="vertical" margin={{ left: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis type="number" allowDecimals={false} tick={{ fill: "#475569", fontSize: 12 }} />
              <YAxis
                type="category"
                dataKey="label"
                width={120}
                tick={{ fill: "#10233B", fontSize: 12 }}
              />
              <RechartsTooltip />
              <Bar dataKey="count" name="Cases" fill="#0F766E" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardBody>
      </Card>

      {/* 5. First response time trends */}
      <Card>
        <CardHeader
          title="First Response Time Trends (ms)"
          description="Daily mean vs nearest-rank P95 first bot reply latency"
        />
        <CardBody className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
            <LineChart data={report.daily_volume}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fill: "#475569", fontSize: 12 }} />
              <YAxis tick={{ fill: "#475569", fontSize: 12 }} />
              <RechartsTooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="avg_ms"
                name="Avg (ms)"
                stroke="#0F766E"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="p95_ms"
                name="P95 (ms)"
                stroke="#10233B"
                strokeWidth={2}
                strokeDasharray="4 3"
              />
            </LineChart>
          </ResponsiveContainer>
        </CardBody>
      </Card>

      {/* 6. Customer feedback distribution */}
      <Card>
        <CardHeader
          title="Customer Feedback Distribution"
          description={`${report.total_ratings} rated of ${report.total_conversations} conversations`}
        />
        <CardBody className="h-[260px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={200}>
            <BarChart data={report.feedback_distribution}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fill: "#475569", fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#475569", fontSize: 12 }} />
              <RechartsTooltip />
              <Bar dataKey="count" name="Conversations" fill="#475569" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardBody>
      </Card>
    </div>
  );
}
