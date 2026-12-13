import AdminNotifications from "@/src/views/admin/AdminNotifications";
import { Metadata } from "next";

export const metadata: Metadata = {
    title: "App Notifications - Admin - Women Skills Hub",
    description: "The home for upskilling for financial independence"
};

const page = () => {
    return (
        <AdminNotifications />
    )
}
export default page
