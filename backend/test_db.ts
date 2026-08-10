import mongoose from 'mongoose';
import { User } from './src/modules/users/user.model';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
dotenv.config();

async function run() {
  await mongoose.connect(process.env.MONGODB_URI as string);
  const user = await User.findOne({ email: 'instructor@lms.com' }).select('+passwordHash');
  console.log('user email:', user?.email);
  if(user) {
    const isMatch = await bcrypt.compare('123456', user.passwordHash);
    console.log('match:', isMatch);
  }
  await mongoose.disconnect();
}
run().catch(console.error);
