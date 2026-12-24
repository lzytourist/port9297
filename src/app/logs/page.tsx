import { redirect } from "next/navigation";

/** CloudWatch Logs opens on its log groups, as in the console. */
export default function LogsHome() {
  redirect("/logs/groups");
}
