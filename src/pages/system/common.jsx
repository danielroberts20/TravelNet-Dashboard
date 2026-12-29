import { Link } from 'react-router-dom'
import { STATUS_TONE } from '../../ui'

export const tone = (status) => STATUS_TONE[status] || 'gray'

export const BackLink = () => <p className="tn-foot"><Link to="/system">System</Link></p>
