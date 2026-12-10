import './style.css';
import {MaterialProvider} from './components/MaterialUI.js';
export const metadata={title:'GlobalBusiness',description:'Independent talent arena for professional challenges.'};
export default function RootLayout({children}){return <html lang="en"><body><MaterialProvider>{children}</MaterialProvider></body></html>}
