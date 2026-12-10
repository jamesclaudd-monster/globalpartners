'use client';
import {createTheme,ThemeProvider} from '@mui/material/styles';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
const theme=createTheme({palette:{mode:'dark',primary:{main:'#79b5ff'},background:{default:'#0c101c',paper:'#151e30'},error:{main:'#ff8291'}},shape:{borderRadius:12},typography:{fontFamily:'Inter, system-ui, sans-serif',button:{textTransform:'none',fontWeight:600}},components:{MuiButton:{defaultProps:{disableElevation:true}},MuiPaper:{styleOverrides:{root:{backgroundImage:'none'}}}}});
export function MaterialProvider({children}){return <ThemeProvider theme={theme}>{children}</ThemeProvider>}
export function ActionButton({className='',type='submit',...props}){return <Button type={type} className={className} color={className.includes('dangerButton')?'error':'primary'} variant={className.includes('primary')?'contained':className.includes('outline')||className.includes('dangerButton')?'outlined':'text'} {...props}/>}
export function Surface({component='section',...props}){return <Paper component={component} elevation={0} {...props}/>}
