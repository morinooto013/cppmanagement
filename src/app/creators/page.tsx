import { getCreators, getFormFields } from "@/lib/data";
import CreatorsTable from "@/components/CreatorsTable";
import FetchKeywordButton from "@/components/FetchKeywordButton";
import DetectDuplicatesButton from "@/components/DetectDuplicatesButton";
import Link from "next/link";

export default async function CreatorsPage() {
  const [creators, fields] = await Promise.all([getCreators(), getFormFields()]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">创作者 ({creators.length})</h1>
        <div className="flex items-center gap-2">
          <DetectDuplicatesButton />
          <FetchKeywordButton />
          <Link
            href="/add"
            className="px-4 py-2 rounded-md bg-gray-900 text-white text-sm hover:bg-gray-700"
          >
            + 粘贴录入
          </Link>
        </div>
      </div>
      <CreatorsTable creators={creators} fields={fields} />
    </div>
  );
}
