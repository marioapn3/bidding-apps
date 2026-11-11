import PageHeader from "@/components/PageHeader";
import Link from "next/link";
import AssetForm from "@/components/AssetForm";

export default async function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <PageHeader title="Edit asset" description="Update asset details, valuation, availability, and photos."><Link className="btn ghost" href="/admin/assets">Back to assets</Link></PageHeader>
      <AssetForm assetId={id} />
    </>
  );
}
