import { getChallengePosts } from "@/lib/data";
import ChallengeTable from "@/components/ChallengeTable";

export default async function ChallengePage() {
  const posts = await getChallengePosts();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">新人任务（{posts.length}）</h1>
        <p className="text-sm text-gray-500 mt-1">
          来源:Google 表单中标记为「新規メンバー向けチャレンジ」的投稿,按邮箱聚合。
          确认某人完成新人任务后,点「导入大表」即可转为正式创作者。
        </p>
      </div>
      <ChallengeTable posts={posts} />
    </div>
  );
}
