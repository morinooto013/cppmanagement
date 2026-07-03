import PasteForm from "@/components/PasteForm";

export default function AddPage() {
  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold">粘贴录入</h1>
        <p className="text-sm text-gray-500 mt-1">
          把创作者信息整段粘贴进来(邮件、聊天记录、表格片段都行),系统会自动识别字段,确认后保存。
        </p>
      </div>
      <PasteForm />
    </div>
  );
}
