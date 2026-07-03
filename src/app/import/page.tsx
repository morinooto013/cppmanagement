import ImportForm from "@/components/ImportForm";

export default function ImportPage() {
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold">批量导入(Excel / CSV)</h1>
        <p className="text-sm text-gray-500 mt-1">
          从 Excel 把数据另存为 CSV,或直接粘贴表格内容。第一行作为表头,系统按表头自动匹配字段,认不出的列存为动态字段。
        </p>
      </div>
      <ImportForm />
    </div>
  );
}
