<section class="introduction" style="background-color: #2B2E34;">
    <div class="innerIntro">
        <div class="overlay"></div>
            <!-- This gets a background image if it is set. If not, it will get the video -->
            <?php
                // Get the background image sub field value (assumes it's the image URL)
                $background_image_url = get_sub_field('background_image');
                

                // Check if the background_image sub field has a value
                if ($background_image_url) {
                    // Display the <div> with the background image
                    echo '<div class="imageContainer topBG" style="background-image: url(' . esc_url($background_image_url) . ');">';
                    // Your content goes here (if any)
                    echo '</div>';
                } else {
                    // Display the Vimeo video <iframe> if the background_image sub field is empty
                    $video_id = get_sub_field('header_background_video');

                    if ( is_front_page() ) {                        
                        // echo '<iframe style="opacity:0;" class="vimeoVid topBG desktopVid" src="https://player.vimeo.com/video/869253435?&amp;autoplay=1&amp;loop=1&amp;autopause=0&amp;muted=1&amp;background=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen="" title="Banner UK" data-ready="true" frameborder="0"></iframe>';
                        // NBM 1.3.2: the videos now live in this site's uploads instead of Holdens' Cloudflare
                        // account, re-encoded (desktop 10 MB instead of a 39 MB AV1 file) with a poster frame.
                        $nbmVid = nbm_video_url( '' );
                        echo '<video class="vimeoVid topBG desktopVid" autoplay muted loop playsinline preload="none" poster="' . esc_url( $nbmVid . 'hero-desktop-poster-v2.jpg' ) . '" data-src="' . esc_url( $nbmVid . 'hero-desktop-v2.mp4' ) . '"></video>';
                        // echo '<iframe style="opacity:0;" class="vimeoVid topBG mobileVid" src="https://player.vimeo.com/video/869061484?&amp;autoplay=1&amp;loop=1&amp;autopause=0&amp;muted=1&amp;background=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen="" title="Banner UK" data-ready="true" frameborder="0"></iframe>';
                        echo '<video class="vimeoVid topBG mobileVid" autoplay muted loop playsinline preload="none" poster="' . esc_url( $nbmVid . 'hero-mobile-poster-v2.jpg' ) . '" data-src="' . esc_url( $nbmVid . 'hero-mobile-v2.mp4' ) . '"></video>';
                        echo nbm_hero_video_loader(); // only the video this screen shows gets loaded
                    } else {
                        echo '<iframe style="opacity:0;" class="vimeoVid topBG" src="https://player.vimeo.com/video/' . $video_id . '&amp;autoplay=1&amp;loop=1&amp;autopause=0&amp;muted=1&amp;background=1" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen="" title="Banner UK" data-ready="true" frameborder="0"></iframe>';
                    }
                }
            ?>
        <div class="wrapper">
            <div class="titleWrapper">
                <?php if ( is_front_page() ) : // NBM 1.5.0: the keyword line is the H1; the slogan keeps the old heading's look (nbm_h1look_css). ?>
                <?php echo nbm_h1look_css(); ?>
                <div class="<?php the_sub_field('center_the_title'); ?> revealTitle nbm-h1look"><h1 class="nbm-kicker" style="display:block;font-size:clamp(14px,1.5vw,19px);letter-spacing:.08em;text-transform:uppercase;color:#e3f74d;margin:0 0 14px;font-weight:600;line-height:1.3;max-width:none;text-align:inherit">New &amp; Used MAN TGE Vans for Sale</h1><?php the_sub_field('main_title'); ?></div>
                <h2 class="<?php the_sub_field('center_the_title'); ?>">One of the UK's leading <a class="nbm-h2-link" href="<?php echo esc_url( home_url( '/man-tge-for-sale/' ) ); ?>">MAN TGE</a> dealers: new and used vans, leasing, conversions and servicing from our Leeds, Burnley and Rochdale branches, covering the north west and Yorkshire.</h2>
                <?php elseif ( function_exists( 'nbm_branch_h1' ) && '' !== ( $nbmH1 = nbm_branch_h1( get_queried_object_id() ) ) ) : // NBM 1.5.0: Leeds and Burnley: "Vans for Sale in Leeds" is the H1. ?>
                <?php echo nbm_h1look_css(); ?>
                <div class="<?php the_sub_field('center_the_title'); ?> revealTitle nbm-h1look"><h1 class="nbm-kicker" style="display:block;font-size:clamp(14px,1.5vw,19px);letter-spacing:.08em;text-transform:uppercase;color:#e3f74d;margin:0 0 14px;font-weight:600;line-height:1.3;max-width:none;text-align:inherit"><?php echo esc_html( $nbmH1 ); ?></h1><?php the_sub_field('main_title'); ?></div>
                <h2 class="<?php the_sub_field('center_the_title'); ?>"><?php the_sub_field('sub_title'); ?></h2>
                <?php elseif ( function_exists( 'nbm_branch_kicker' ) && '' !== ( $nbmKicker = nbm_branch_kicker( get_queried_object_id() ) ) ) : // NBM 1.4.2 (Rochdale, unchanged until sales there are confirmed). ?>
                <h1 class="<?php the_sub_field('center_the_title'); ?> revealTitle"><span class="nbm-kicker" style="display:block;font-size:clamp(14px,1.5vw,19px);letter-spacing:.08em;text-transform:uppercase;color:#e3f74d;margin-bottom:14px;font-weight:600;line-height:1.3"><?php echo esc_html( $nbmKicker ); ?></span><?php the_sub_field('main_title'); ?></h1>
                <h2 class="<?php the_sub_field('center_the_title'); ?>"><?php the_sub_field('sub_title'); ?></h2>
                <?php else : ?>
                <h1 class="<?php the_sub_field('center_the_title'); ?> revealTitle"><?php the_sub_field('main_title'); ?></h1>
                <h2 class="<?php the_sub_field('center_the_title'); ?>"><?php the_sub_field('sub_title'); ?></h2>
                <?php endif; ?>
            </div>
            <?php if( have_rows('buttons') ): ?>
                <div class="buttonsWrap">
                    <?php while( have_rows('buttons') ): the_row(); ?>
                        <?php if( get_sub_field('external_website_link') ) { ?>
                            <a target="_blank" class="button glassButton uppercase" href="<?php the_sub_field('button_link'); ?>"><?php the_sub_field('button_text'); ?></a>
                        <?php } else { ?>
                            <a class="button glassButton uppercase" href="<?php the_sub_field('button_link'); ?>"><?php the_sub_field('button_text'); ?></a>
                        <?php } ?>
                    <?php endwhile; ?>
                </div>
            <?php endif; ?>
            <div class="downWrapper" style="opacity:0;transform:translateY(50px);">
                <a href="#more" class="down">
                    <svg xmlns="http://www.w3.org/2000/svg" width="38" height="65.531" viewBox="0 0 38 65.531"><g transform="translate(-940.893 -992.469)"><g transform="translate(960 1030.617) rotate(45)"><g transform="translate(-2.88 -2.88)"><path class="arrowLine" d="M9.7,0V9.7H0" transform="translate(0 0)" fill="none" stroke="#e3f74d" stroke-width="2"/></g><g transform="translate(-13.779 -13.779)"><path class="arrowLine" d="M20.474,20.474,0,0" fill="none" stroke="#e3f74d" stroke-width="2"/></g></g><g transform="translate(978.893 992.469) rotate(90)" fill="none" stroke="#e3f74d" stroke-width="2"><rect width="65.531" height="38" rx="19" stroke="none"/><rect x="1" y="1" width="63.531" height="36" rx="18" fill="none"/></g></g></svg>
                </a>
            </div>
        </div>
    </div>
</section>
<section class="" id="more"></section>