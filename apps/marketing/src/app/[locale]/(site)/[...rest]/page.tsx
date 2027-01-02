import { type Metadata } from "next";
import { notFound } from "next/navigation";

export const generateMetadata = (): Metadata => notFound();

const UnknownAddressPage = () => notFound();

export default UnknownAddressPage;
