<?php
/**
 * Dynamic Content
 */

if( have_rows('flexible_content') ){
    $nbmRow = 0;
    while ( have_rows('flexible_content') ) {
        the_row();
        $templateName = get_row_layout();
        get_template_part( 'dynamic/'.$templateName );
        // NBM: branch pages show the live van stock straight after their opening section.
        if ( 0 === $nbmRow++ && function_exists( 'nbm_branch_stock_section' ) ) {
            nbm_branch_stock_section();
        }
    }
}

?>