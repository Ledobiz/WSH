import {
  Body,
  Container,
  Head,
  Html,
  Img,
  Preview,
  pixelBasedPreset,
  Section,
  Tailwind,
  Text,
} from '@react-email/components';

interface PasswordCodeEmailProps {
    userName: string;
    code: string;
    minutes: number;
}

/** The code the student types into the mobile app to choose a new password. */
export const PasswordCodeEmail = ({ userName, code, minutes }: PasswordCodeEmailProps) => {
    return (
        <Html>
            <Head />
            <Tailwind config={{ presets: [pixelBasedPreset] }}>
                <Body className="bg-[#6a1b9a] py-2.5">
                    <Preview>Your Women Skills Hub password code is {code}</Preview>
                    <Container className="bg-white border border-solid border-[#f0f0f0] p-[45px]">
                        <Img
                            src='https://res.cloudinary.com/asifatkazeem/image/upload/v1766900704/mkk11iymqwpcrkvcmq7o.jpg'
                            width="40"
                            height="33"
                            alt="Women Skills Hub"
                        />
                        <Section>
                            <Text className="text-base font-light text-[#404040] leading-[26px]">
                                Hi {userName},
                            </Text>
                            <Text className="text-base font-light text-[#404040] leading-[26px]">
                                Someone asked to reset the password for your Women Skills Hub account in our
                                mobile app. If this was you, enter this code in the app:
                            </Text>
                            <Text className="text-[32px] font-bold tracking-[8px] text-[#6a1b9a] text-center my-[24px]">
                                {code}
                            </Text>
                            <Text className="text-base font-light text-[#404040] leading-[26px]">
                                The code works for {minutes} minutes. If you didn&apos;t ask for it, ignore this
                                email: your password stays the same.
                            </Text>
                            <Text className="text-base font-light text-[#404040] leading-[26px]">
                                To keep your account secure, please don&apos;t share this code with anyone.
                            </Text>
                            <Text className="text-base font-light text-[#404040] leading-[26px]">
                                Warm Regards,
                            </Text>
                        </Section>
                    </Container>
                </Body>
            </Tailwind>
        </Html>
    );
};

export default PasswordCodeEmail;
