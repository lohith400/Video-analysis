import { useState } from "react";
import { Bike, Car, Download, Footprints, ShieldAlert, Users } from "lucide-react";
import { downloadText, formatClock, reportToCsv } from "../lib/data";
import { CountsBreakdown, PedestrianSummary, PerVehicleTable, PlatesTable, TwoWheelerTable, ViolationsList } from "./analysis";
import { Button, Card, CardHeader, Stat, Tabs } from "./ui";

/** Full session report: KPIs, class breakdown, pedestrians, and detail tables. */
export default function SessionReport({ report, title = "Session report", actions }) {
  const [tab, setTab] = useState("plates");
  const twoWheelerTotal = report.counts.two_wheeler || 0;

  const exportCsv = () => {
    const stamp = String(report.generatedAt).replace(/[:T]/g, "-").slice(0, 19);
    downloadText(`iris_session_report_${stamp}.csv`, reportToCsv(report));
  };

  const tabs = [
    { id: "plates", label: "Number plates", count: report.plates.length },
    { id: "helmets", label: "Helmet checks", count: report.twoWheelers.length },
    { id: "violations", label: "Violations", count: report.violations.length, alert: true },
    ...(report.perVehicle.length ? [{ id: "vehicles", label: "Every vehicle", count: report.perVehicle.length }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">Generated {formatClock(report.generatedAt) || report.generatedAt}</p>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <Button variant="secondary" icon={Download} onClick={exportCsv}>
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Vehicles counted" value={report.counts.total} icon={Car} />
        <Stat label="Two-wheelers" value={twoWheelerTotal} icon={Bike} hint={`${report.twoWheelers.length} checked for helmets*`} />
        <Stat label="Helmet violations" value={report.violations.length} icon={ShieldAlert} tone={report.violations.length ? "danger" : "success"} />
        <Stat label="Pedestrians" value={report.pedestrians.total} icon={Footprints} />
      </div>

      {report.twoWheelers.length !== twoWheelerTotal && (
        <p className="-mt-1 text-xs text-slate-500">
          * Helmets are checked on every two-wheeler the camera sees; only those that crossed the counting line are counted.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Vehicles by class" icon={Car} subtitle="Counted once, when crossing the line" />
          <CountsBreakdown counts={report.counts} />
        </Card>
        <Card>
          <CardHeader title="Pedestrians" icon={Users} />
          <PedestrianSummary pedestrians={report.pedestrians} />
        </Card>
      </div>

      <Card>
        <Tabs tabs={tabs} value={tab} onChange={setTab} label="Report details" />
        {tab === "plates" && <PlatesTable plates={report.plates} />}
        {tab === "helmets" && <TwoWheelerTable rows={report.twoWheelers} />}
        {tab === "violations" && <ViolationsList violations={report.violations} />}
        {tab === "vehicles" && <PerVehicleTable rows={report.perVehicle} />}
      </Card>
    </div>
  );
}
