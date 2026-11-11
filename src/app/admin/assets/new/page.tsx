import PageHeader from "@/components/PageHeader";
import Link from "next/link";
import AssetForm from "@/components/AssetForm";

export default function NewAssetPage() {
  return (
    <>
      <PageHeader title="New asset" description="Add an asset to your inventory. You can upload photos after saving."><Link className="btn ghost" href="/admin/assets">Back to assets</Link></PageHeader>
      <AssetForm />
    </>
  );
}
