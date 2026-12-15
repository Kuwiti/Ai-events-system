import type { Metadata } from 'next';
import '@fontsource-variable/noto-sans-arabic';
import '@fontsource-variable/noto-sans';
import './styles.css';

export const metadata:Metadata={title:'AI CLUB Events · فعاليات نادي الذكاء الاصطناعي',description:'Registration and attendance for AI Club events.',icons:{icon:'/brand/event.svg',apple:'/brand/event.svg'},robots:{index:false,follow:false}};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="ar" dir="rtl" suppressHydrationWarning><body>{children}</body></html>;
}
